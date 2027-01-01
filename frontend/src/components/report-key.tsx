"use client";
import { useRef, useState, type ChangeEvent, type FormEvent, type ReactNode, type RefObject } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, Download, KeyRound, LockKeyhole } from "lucide-react";
import type { PrivateKey } from "openpgp";
import { api, errorLabel, Notice } from "@/lib/api";
import { assertWallet } from "@/lib/use-wallet";
import { keyStatement, programApi, sandbox, short, type KeyRecord, type Registry } from "@shared/program";
import { Dialog, Empty, Retry } from "./common";
import { CopyPublic } from "./copy-public";
import { draftKey } from "@/lib/report-draft";
import { lockSecret, lockStatement, lockWith, newLock, suggestPassphrase, walletLock } from "@/lib/wallet-lock";
import type { Session } from "./wallet";

// A reset in a second tab must not delete a key while registration is in flight.
function withKeyLock<T>(name: string, task: () => Promise<T>) {
  return navigator.locks ? navigator.locks.request(name, task) : task();
}

function Passphrase({ isNew }: { isNew: boolean }) {
  const [made, setMade] = useState("");
  const [copied, setCopied] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  async function copy() {
    try { await navigator.clipboard.writeText(made); setCopied(true); }
    catch { field.current?.select(); }
  }
  if (made) return <>
    <label>Report passphrase<input ref={field} name="passphrase" readOnly value={made}
      onFocus={event => event.currentTarget.select()}/></label>
    <div className="row">
      <button className="link" type="button" onClick={copy} aria-live="polite">
        {copied ? <><Check size={15} aria-hidden/>Passphrase copied</> : <><Copy size={15} aria-hidden/>Copy passphrase</>}</button>
      <button className="link" type="button" onClick={() => { setMade(""); setCopied(false); }}>Write my own</button>
    </div>
    <p className="hint">Save it in a password manager before you continue.</p>
  </>;
  return <>
    <label>Report passphrase<input type="password" name="passphrase" autoComplete={isNew ? "new-password" : "current-password"}
      placeholder={isNew ? "At least 12 characters" : "Unlock locally"} minLength={12} maxLength={256} required /></label>
    {isNew && <>
      <label>Confirm passphrase<input name="confirm" type="password" autoComplete="new-password" required /></label>
      <div className="row"><button className="link" type="button" onClick={() => setMade(suggestPassphrase())}>Make one for me</button></div>
    </>}
  </>;
}

export function KeyGate({ session, children, requireReviewer, beforeLock, onLock, ownOnly = false }: {
  session: Session; children: (key: PrivateKey, reviewer: KeyRecord | null) => ReactNode;
  requireReviewer?: boolean; beforeLock?: RefObject<(() => Promise<boolean>) | null>;
  onLock?: () => void; ownOnly?: boolean;
}) {
  const { account, wallet, project } = session;
  const storage = "cipherbounty:pgp:" + project.address + ":" + account;
  const endpoint = programApi(project, "keys");
  const queryKey = ["keys", project.address, account, project.triagerEpoch, session.login, ownOnly];
  const cache = useQueryClient();
  const awaitingApproval = session.login === "triager" && project.address !== sandbox.address && account === project.triager;
  const registry = useQuery({ queryKey, queryFn: () => api<Registry>(ownOnly ? endpoint + "?view=own" : endpoint, account),
    refetchInterval: q => awaitingApproval && q.state.data?.own && !q.state.data.own.approval ? 30_000 : false });
  const [armor, setArmor] = useState(() => {
    try { return localStorage.getItem(storage); }
    catch { return undefined; }
  });
  const [key, setKey] = useState<PrivateKey>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState("");
  const [manual, setManual] = useState<false | "chosen" | "needed">(false);
  const [file, setFile] = useState<string>();
  const [restore, setRestore] = useState(false);
  const [reset, setReset] = useState(false);
  const [created, setCreated] = useState(false);

  if (registry.error) return <Retry retry={registry.refetch} text={errorLabel(registry.error)} />;
  if (armor === undefined) return <Retry text="Enable local storage to use encrypted report keys." retry={() => location.reload()}/>;
  if (!registry.data) return <p role="status">Checking report keys…</p>;
  const { own, reviewer } = registry.data;
  if (ownOnly && !own) return <Retry retry={registry.refetch}
    text="Could not find the original key for this draft. Check your wallet and program." />;
  if (requireReviewer && (!reviewer || (project.address !== sandbox.address && !reviewer.approval))) {
    return <Empty title={reviewer ? "Waiting for customer approval" : "Waiting for the triager’s key"}
      action={<button className="btn secondary" disabled={registry.isFetching} onClick={() => registry.refetch()}>Check again</button>}>
      {reviewer ? "The customer must confirm the triager’s key before you can submit." :
        "The assigned triager must register a public key in the workspace before you can encrypt a report."}
    </Empty>;
  }
  const needsFile = restore || (!!own && !armor);
  const isNew = !own && !armor && !needsFile;
  const pending = !own && !!armor;
  const lock = walletLock(needsFile ? file : armor);
  const byWallet = isNew ? !manual : !!lock;

  async function askWallet(id: string) {
    const signature = await wallet.signMessage({ account, message: lockStatement(account, project.address, id) });
    await assertWallet(wallet);
    return lockSecret(signature);
  }
  async function newWalletKey(makeKey: (secret: string) => Promise<{ privateKey: string }>) {
    const id = newLock();
    setStep("Signature 1 of 3 locks your key.");
    const secret = await askWallet(id);
    if (secret) setStep("Signature 2 of 3 is the same message. It checks that your wallet can open the key again.");
    if (!secret || await askWallet(id) !== secret) {
      setManual("needed");
      throw new Notice("This wallet can’t lock a report key. Use a passphrase instead.");
    }
    return { secret, candidate: lockWith((await makeKey(secret)).privateKey, id) };
  }
  async function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    const backup = event.target.files?.[0];
    setError("");
    if (!backup) return setFile(undefined);
    if (!backup.size || backup.size > 25000) {
      setFile(undefined);
      return setError("Select your encrypted .asc backup.");
    }
    setFile(await backup.text());
  }

  async function startOver() {
    if (!pending || busy) return;
    setBusy(true);
    setError("");
    try {
      await assertWallet(wallet);
      if (!navigator.locks) throw new Notice("This browser cannot check for changes in other tabs. Your key was kept.");
      await withKeyLock(storage, async () => {
        const latest = await api<Registry>(endpoint, account);
        if (latest.own !== null) {
          if (latest.own) cache.setQueryData(queryKey, latest);
          throw new Notice(latest.own ? "This key is already registered. Unlock it instead." :
            "Could not verify registration. Your key is still on this device.");
        }
        if (localStorage.getItem(storage) !== armor || localStorage.getItem(draftKey(project.address, account)) !== null) {
          throw new Notice("A local key changed or an encrypted draft exists. Your key was kept.");
        }
        localStorage.removeItem(storage);
      });
      setArmor(null);
    } catch (err) { setError(errorLabel(err)); }
    finally { setReset(false); setBusy(false); }
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    let passphrase = String(data.get("passphrase"));
    setBusy(true);
    setError("");
    try {
      const { hasFingerprint, makeKey, unlock } = await import("@/lib/seal");
      let candidate = armor;
      if (needsFile) {
        if (!file) throw new Notice("Select your encrypted .asc backup.");
        candidate = file;
      } else if (isNew && !byWallet) {
        if (data.has("confirm") && data.get("confirm") !== passphrase) throw new Notice("Passphrases must match.");
        candidate = (await makeKey(passphrase)).privateKey;
      }
      await assertWallet(wallet);
      if (isNew && byWallet) ({ candidate, secret: passphrase } = await newWalletKey(makeKey));
      else if (lock && candidate) {
        if (own && !await hasFingerprint(candidate, own.fingerprint)) {
          throw new Notice("This is not the key you registered for this program. Choose the backup file of that key.");
        }
        setStep(own ? "Sign the message in your wallet to open your key." : "Signature 1 of 2 opens your key.");
        passphrase = await askWallet(lock) ?? "";
      }
      if (!candidate) throw new Notice("No report key available.");
      const unlocked = await unlock(candidate, passphrase, own?.fingerprint).catch(err => {
        throw lock ? new Notice("This wallet signature didn’t open the key. Use the wallet that created it.") : err;
      });
      const encrypted = candidate;
      await withKeyLock(storage, async () => {
        if (localStorage.getItem(storage) !== armor) throw new Notice("Your local key changed. Reload before continuing.");
        if (encrypted !== armor) {
          try { localStorage.setItem(storage, encrypted); }
          catch { throw new Notice("Could not save your encrypted key. Check storage permissions and free space on this device."); }
        }
      });
      setArmor(candidate);
      setRestore(false);
      setFile(undefined);
      if (!own) {
        if (byWallet) setStep("Signature " + (isNew ? "3 of 3" : "2 of 2") + " registers your public key.");
        const signature = await wallet.signMessage({ account, message: keyStatement(account, unlocked.getFingerprint(), project.address) });
        await assertWallet(wallet);
        const result = await withKeyLock(storage, async () => {
          if (localStorage.getItem(storage) !== encrypted) throw new Notice("Your local key changed. Reload before continuing.");
          return api<Registry>(endpoint, account, { armor: unlocked.toPublic().armor(), signature });
        });
        cache.setQueryData(queryKey, result);
        if (account === project.triager) void cache.invalidateQueries({queryKey: ["program", project.address]});
        setCreated(true);
      }
      form.reset();
      setKey(unlocked);
    } catch (err) { setError(errorLabel(err)); }
    finally { setStep(""); setBusy(false); }
  }

  function backup() {
    if (!armor) return;
    const url = URL.createObjectURL(new Blob([armor], {type: "application/pgp-keys"}));
    const a = document.createElement("a");
    a.href = url;
    a.download = "hushbug-" + project.address.slice(0, 10) + "-" + account.slice(0, 10) + ".asc";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }
  if (key && own) return <>
    <div className="between key-strip">
      <span className="hint"><KeyRound size={16}/>Report key <code>{short(own.fingerprint)}</code></span>
      <div className="row"><button className="link" onClick={backup}><Download size={15}/>Save backup</button>
        <button className="link" disabled={busy} onClick={async () => {
          setBusy(true);
          try {
            if (!beforeLock?.current || await beforeLock.current()) {
              setKey(undefined);
              onLock?.();
            }
          }
          finally { setBusy(false); }
        }}><LockKeyhole size={15}/>Lock</button></div>
    </div>
    {created && <p className="hint">Save a backup now to open your reports on another device. {walletLock(armor)
      ? "You need this wallet and the backup file together." : "Keep the passphrase separate."}</p>}
    {awaitingApproval && !own.approval &&
      <div className="stack-tight">
        <strong>Report key fingerprint</strong>
        <code>{own.fingerprint}</code>
        <CopyPublic fingerprint={own.fingerprint}/>
        <p>Share this fingerprint with the customer for approval. Keep the backup private.</p>
      </div>}
    {children(key, reviewer)}
  </>;
  return <><form key={isNew ? "new" : pending ? "pending" : "existing"} className="panel stack" onSubmit={onSubmit}>
    <h2>{isNew ? "Create a report key" : pending ? "Finish key registration" :
      needsFile ? "Restore your report key" : "Unlock your report key"}</h2>
    <p>{isNew && byWallet
      ? "The key encrypts your reports in this browser. Your wallet locks it with a signature, so you have no passphrase to remember."
      : isNew ? "Choose a new passphrase for encrypted reports, not one from your wallet or another site. Nobody can reset it."
      : pending ? "Your key is saved on this device. " + (byWallet ? "Two signatures in your wallet open and register it."
        : "Enter the same passphrase and sign the registration message in your wallet.")
      : needsFile && !file ? "Choose the .asc backup file that you saved for this program."
      : byWallet ? "Your wallet locked this key. Sign one message to open it."
      : "Your encrypted key stays on this device. Nobody can reset a lost passphrase."}</p>
    {byWallet && <p className="hint">{isNew ? "Your wallet asks for three signatures. They cost no gas and send no transaction." : "Signing costs no gas."}</p>}
    <fieldset className="stack" disabled={busy}>
      {needsFile && <label>Encrypted key backup<input type="file" name="backup" required accept=".asc" onChange={chooseFile}/></label>}
      {!byWallet && (!needsFile || file) && <Passphrase isNew={isNew}/>}
      <div className="between">
        <button className="btn" type="submit">{busy ? step ? "Check your wallet…" : "Checking key…" :
          isNew ? byWallet ? "Create key with wallet" : "Create and sign key" :
          needsFile ? "Restore key" : own ? byWallet ? "Unlock with wallet" : "Unlock key" : "Sign and register key"}</button>
        {isNew && manual !== "needed" && <button className="link" type="button"
          onClick={() => { setManual(!manual && "chosen"); setError(""); }}>
          {manual ? "Use my wallet instead" : "Use a passphrase instead"}</button>}
        {armor && own && <button className="link" type="button" onClick={() => { setRestore(!restore); setFile(undefined); setError(""); }}>
          {restore ? "Use local key" : "Use backup"}</button>}
        {pending && <button className="link" type="button" onClick={() => setReset(true)}>Start over</button>}
      </div>
    </fieldset>
    {step && <p role="status">{step}</p>}
    {error && <p role="alert">{error}</p>}
  </form>
    {reset && pending && <Dialog title="Discard this unregistered key?" close={() => setReset(false)}>
      <p>Start over with a new key. We’ll check registration and saved drafts before deleting this key from your device.</p>
      <div className="row">
        <button className="btn secondary" data-initial-focus disabled={busy} onClick={() => setReset(false)}>Cancel</button>
        <button className="btn danger" disabled={busy} onClick={startOver}>Discard unregistered key</button>
      </div>
    </Dialog>}
  </>;
}
