import assert from "node:assert/strict";
import { test } from "node:test";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { privateKeyToAccount } from "viem/accounts";
import { getAddress, getContractAddress, hexToString, keccak256, toHex } from "viem";
import { policyHash } from "../../backend/shared/policy.ts";
import { testProgram, isolatedDatabase } from "./isolated.mjs";
import { launch, button, connect, injectWallet, signIn, link } from "./browser.mjs";
import { accessible, layout, screenshot } from "./checks.mjs";
import { origin, runApp, stopApp, waitForProgram } from "./isolated-app.mjs";
import { programChain } from "./v3-chain.mjs";

const title = "Synthetic balance label";
const summary = "Refresh the balance label after each deposit.";

test("a V3 program opens with proven rewards, waits for funds, and pays without a customer decision",
  {timeout:360_000}, async t => {
  const db = await isolatedDatabase(t);
  const { storeVerifiedProgram } = await import("../../backend/server/programs.ts");
  const seed = randomBytes(32).toString("hex");
  const identity = role => privateKeyToAccount(keccak256(toHex(seed+role)));
  const sponsor = identity("sponsor"), triager = identity("triager"), author = identity("researcher");
  const policy = {version:3,title:"V3 fixture",triager:triager.address,cap:"40",minimums:["1","5","10","20"],settlement:86400,
    description:"Local synthetic receipt review.",rules:"Only use test reports.",scope:["Receipt"]};
  const project = testProgram({...policy,owner:sponsor.address,policyHash:policyHash(sponsor.address,policy),
    address:getContractAddress({from:sponsor.address,nonce:0n}),firstBlock:"1",deployHash:keccak256(toHex("test V3 program"))});
  await storeVerifiedProgram(project);
  const path = "/programs/"+project.address, api = origin+"/api"+path;
  const network = await programChain(seed,project,author.address,origin);
  const errors = network.errors, refused = [];
  const dir = await mkdtemp("v3-test-");
  let app, browser, report;
  const logged = fn => async (...args) => {
    try { return await fn(...args); }
    catch (error) { errors.push(error.message); throw error; }
  };
  const pass = wallet => keccak256(toHex(seed+wallet.address));
  const state = () => fetch(api).then(response => response.json());
  async function login(wallet,section) {
    const page = await (await browser.newContext({reducedMotion:"reduce"})).newPage();
    page.setDefaultTimeout(25_000);
    page.on("pageerror",error => errors.push(error.name));
    page.on("response",response => {
      if (response.status() >= 400) refused.push([response.status(),new URL(response.url()).pathname].join(" "));
    });
    page.on("request",request => {
      if (request.method() !== "POST" || !request.url().startsWith(origin+"/api/")) return;
      const body = request.postData() ?? "";
      if (request.url() === api+"/reports") report = {id:JSON.parse(body).id,award:JSON.parse(body).consent.awardId};
      if (/"(severity|amounts?|rewards?|table|deposit)":/.test(body) || [title,summary].some(text => body.includes(text))) errors.push("The server received a private field");
    });
    await page.route(/^https:\/\//,route => route.abort());
    await page.exposeFunction("testProof",logged((method,request) => network.proof(wallet.address,method,request)));
    await injectWallet(page,wallet.address,logged(async(method,params) => {
      if (method === "eth_sendTransaction") return network.send(wallet.address,params[0]);
      if (method === "eth_signTypedData_v4") {
        const data = JSON.parse(params[1]);
        assert.equal(wallet.address,author.address);
        assert.equal(data.primaryType,"AwardConsent");
        assert.equal(getAddress(data.domain.verifyingContract),project.address);
        return wallet.signTypedData(data);
      }
      assert.equal(method,"personal_sign");
      return wallet.signMessage({message:hexToString(params[0])});
    }),97,origin);
    await connect(page,path+section,origin);
    await signIn(page);
    return page;
  }
  async function key(page,wallet,create=false) {
    if (create) await button(page,"Use a passphrase instead").click();
    await page.locator("[name=passphrase]").fill(pass(wallet));
    if (create) await page.locator("[name=confirm]").fill(pass(wallet));
    await button(page,create ? "Create and sign key" : "Unlock key").click();
    await button(page,"Save backup").waitFor();
  }
  try {
    app = await runApp(dir,network.url,"v3-transport.mjs");
    await waitForProgram(app,project.address);
    for (const route of [path,path+"/triage"]) assert.equal((await fetch(origin+route)).status,200);
    browser = await launch();

    // The rewards and the first deposit are one encrypted request.
    const owner = await login(sponsor,"/customer");
    const setup = owner.getByRole("list",{name:"Program setup"});
    const steps = () => setup.locator("li").evaluateAll(items=>items.map(item=>item.dataset.state));
    await setup.waitFor();
    assert.deepEqual(await steps(),["done","waiting","waiting","now"]);
    for (const width of [1280,320]) {
      await owner.setViewportSize({width,height:900});
      await layout(owner); await accessible(owner);
      await screenshot(owner,"v3-setup-"+width);
    }
    await owner.setViewportSize({width:1280,height:900});
    await button(setup,"Set rewards and fund").click();
    await owner.getByRole("heading",{name:"Open the program"}).waitFor();
    const reward = name => owner.getByRole("textbox",{name:name+" reward",exact:true});
    const deposit = owner.getByRole("textbox",{name:"First deposit",exact:true});
    const review = button(owner,"Review opening");
    for (const [name,value] of [["Low","2"],["Medium","8"],["High","9"],["Critical","40"]]) await reward(name).fill(value);
    await deposit.fill("39");
    assert.ok(await review.isDisabled());
    assert.equal(await reward("High").getAttribute("aria-invalid"),"true");
    await reward("High").fill("15");
    await deposit.fill("40");
    for (const width of [1280,390]) {
      await owner.setViewportSize({width,height:900});
      await layout(owner); await accessible(owner);
      await screenshot(owner,"v3-opening-"+width);
    }
    await button(owner,"Dark mode").click();
    await accessible(owner);
    await screenshot(owner,"v3-opening-dark");
    await button(owner,"Light mode").click();
    await review.click();
    await button(owner,"Open program").click();
    await button(owner,"Finalize opening").click();
    await owner.getByText(/available balance covers one Critical reward/).waitFor();
    assert.deepEqual([(await state()).phase,(await state()).fundsProven],["Open",true]);
    await button(owner,"Reveal rewards").click();
    await owner.getByText("15 cUSDCMock",{exact:true}).waitFor();
    assert.equal(network.reveals.length,4);
    await screenshot(owner,"v3-reward-table");

    const reviewer = await login(triager,"/triage");
    await button(reviewer,"Report inbox").click();
    await key(reviewer,triager,true);
    await owner.reload();
    await button(owner,"Overview").click();
    await setup.waitFor();
    assert.deepEqual(await steps(),["done","done","now","done"]);
    await button(setup,"Check key").click();
    await button(owner,"Review key").click();
    await button(owner,"Approve key").click();
    await owner.getByText(/Triager key approved/).waitFor();
    await button(owner,"Overview").click();
    await owner.getByText("Accepting reports",{exact:true}).waitFor();
    assert.equal(await setup.count(),0);

    const writer = await login(author,"/submit");
    await key(writer,author,true);
    await writer.locator("[name=title]").fill(title);
    await writer.locator("[name=scope]").selectOption("Receipt");
    await writer.locator("[name=severity]").selectOption("Low");
    await writer.locator("textarea[name=description]").fill("The local sandbox label was delayed.");
    await writer.locator("[name=expected]").fill("Display the latest status.");
    await writer.getByRole("checkbox").check();
    // A limit is a definite refusal, so the author can edit the report instead of being asked to check for a receipt.
    const limited = "You already have 10 reports waiting in this program.";
    await writer.route(/\/reports$/,route=>route.request().method()==="POST" ?
      route.fulfill({status:429,json:{error:limited}}) : route.fallback());
    await button(writer,"Encrypt & submit").click();
    await writer.getByText(limited).waitFor();
    await writer.locator("[name=expected]").fill("Display the latest status after a refresh.");
    assert.equal(await writer.getByText(/No receipt found|signed version is locked/).count(),0);
    await writer.unroute(/\/reports$/);
    await writer.getByText("Draft saved on this device for 24 hours.").waitFor();
    await button(writer,"Encrypt & submit").click();
    await writer.getByText("Report submitted",{exact:true}).waitFor();
    await writer.getByRole("list",{name:"After you submit"}).getByText("The contract locks your reward",{exact:true}).waitFor();

    // The triager decides. No customer transaction happens before the reward is final or waiting for funds.
    const row = page => page.locator("button.item").filter({hasText:report.id.slice(0,8)});
    await button(reviewer,"Refresh").click();
    await row(reviewer).click();
    await button(reviewer,"Start review").click();
    await button(reviewer,"Accept report").click();
    await button(reviewer,"Confirm acceptance").click();
    await reviewer.getByText(/After you set the severity, you can send/).waitFor();
    assert.equal(await button(reviewer,"Write bug summary").count(),0);
    await reviewer.getByLabel("Final severity").selectOption("High");
    await screenshot(reviewer,"v3-severity");
    await button(reviewer,"Review severity").click();
    await screenshot(reviewer,"v3-severity-review",{fullPage:false});
    await button(reviewer,"Set severity and lock reward").click();
    await button(reviewer,"Finalize reservation").click();
    await reviewer.getByText(/Needs funds/).first().waitFor();
    assert.equal((await state()).fundsProven,false);
    // The summary waits for the customer's key and for the severity.
    await reviewer.getByText(/customer needs to create a key/).waitFor();
    await owner.goto(origin+path+"/customer");
    await button(owner,"Reviews").click();
    await key(owner,sponsor,true);
    await row(owner).click();
    await owner.getByText(/hasn’t sent a bug summary yet/).waitFor();
    await button(reviewer,"Sync review").click();
    await button(reviewer,"Write bug summary").click();
    await reviewer.getByText(/reward isn’t locked, and it may never be/).waitFor();
    await reviewer.getByLabel("Bug summary for customer").fill(summary);
    await screenshot(reviewer,"v3-summary-editor");
    await button(reviewer,"Send summary").click();
    await button(reviewer,"Send summary").waitFor({state:"detached"});
    await button(owner,"Sync review").click();
    await button(owner,"Read note").click();
    await owner.getByText(summary,{exact:true}).waitFor();
    for (const width of [1280,390]) {
      await owner.setViewportSize({width,height:900});
      await layout(owner); await accessible(owner);
      await screenshot(owner,"v3-summary-"+width);
    }
    await owner.setViewportSize({width:1280,height:900});
    await button(owner,"Funding").click();
    await screenshot(reviewer,"v3-needs-funds");

    await owner.getByRole("textbox",{name:"Amount",exact:true}).fill("60");
    await button(owner,"Review deposit").click();
    await button(owner,"Deposit funds").click();
    await button(owner,"Finalize deposit").click();
    await button(owner,"Finalize deposit").waitFor({state:"detached"});
    await button(owner,"Rewards").click();
    await owner.getByText("Needs funds",{exact:true}).waitFor();
    // The customer can see how much the reward needs, while the balance check stays in the contract.
    await button(owner,"Reveal reward to fund").click();
    await owner.getByText("15 cUSDCMock",{exact:true}).waitFor();
    await button(owner,"Try to lock reward").click();
    await button(owner,"Finalize reservation").click();
    await owner.getByText("Reserved",{exact:true}).first().waitFor();

    // The customer's own unanswered proof does not hold the claim back.
    await button(owner,"Funding").click();
    await button(owner,"Prove funds").click();
    await owner.getByRole("dialog",{name:"Publish the result?"}).getByText(/shows that your balance is below one Critical reward/).waitFor();
    await accessible(owner);
    await screenshot(owner,"v3-proof-dialog",{fullPage:false});
    await button(owner,"Publish result").click();
    await button(owner,"Finalize funds proof").waitFor();
    await link(writer,"View my reports").click();
    await key(writer,author);
    await link(writer,"Check rewards").click();
    const shown = async label => {
      const balance = writer.locator(".balance").filter({hasText:label});
      await button(balance,"Reveal "+label.toLowerCase()).click();
      await balance.getByText("15 cUSDCMock",{exact:true}).waitFor();
    };
    await shown("Reserved reward");
    await button(writer,"Claim reward").click();
    await button(writer,"Finalize claim").click();
    await shown("Transferred reward");
    await writer.setViewportSize({width:390,height:844});
    await layout(writer); await accessible(writer);
    await screenshot(writer,"v3-paid-390");
    await button(owner,"Finalize funds proof").click();
    await owner.getByText(/available balance covers one Critical reward/).waitFor();

    assert.equal(network.receipts.size,network.steps);
    const {rows} = await db.query(
      "SELECT p.tx_hash FROM reports r JOIN program_receipts p ON r.vault=p.vault AND r.award_id=p.paid_award WHERE r.id=$1",[report.id]);
    assert.deepEqual(rows,[{tx_hash:[...network.receipts.keys()][10]}]);
    await writer.goto(origin+path);
    await writer.getByText("Covers one Critical reward",{exact:true}).filter({visible:true}).waitFor();
    for (const width of [1280,390]) {
      await writer.setViewportSize({width,height:900});
      await layout(writer); await accessible(writer);
      await screenshot(writer,"v3-overview-"+width);
    }
    assert.deepEqual(errors,[]);
  } catch (error) {
    if (errors.length) t.diagnostic("Test adapter errors: "+errors.join(", "));
    if (refused.length) t.diagnostic("Refused requests: "+refused.join(", "));
    const pages = browser?.contexts().flatMap(context => context.pages()) ?? [];
    for (const [i,page] of pages.entries()) await screenshot(page,"v3-failure-"+i).catch(() => {});
    throw error;
  } finally {
    await browser?.close();
    await stopApp(app);
    network.close();
    await rm(dir,{recursive:true,force:true});
  }
});
