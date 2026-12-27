/** A mistake in the server settings. The log shows `code`, the name of the setting, and never its value. */
export class ConfigurationError extends Error {
  constructor(public code: string, problem: string) {
    super(code + " " + problem);
    this.name = "ConfigurationError";
  }
}

export const loopback = (host: string) => ["localhost", "127.0.0.1"].includes(host);
export const bindProblem = "must be a loopback address, unless CIPHERBOUNTY_ORIGIN names the public address";
export const headerProblem = "must name the request header in which the hosting proxy sends the client address";

/** Names every setting that would make requests fail later. It never repeats a value, which can hold a key. */
export function configurationProblems(env: Record<string, string | undefined>) {
  const { CIPHERBOUNTY_ORIGIN: origin, CIPHERBOUNTY_CLIENT_IP_HEADER: header, CIPHERBOUNTY_BIND: bind,
    CIPHERBOUNTY_DATABASE_URL: database, PORT: port } = env;
  const url = origin ? URL.parse(origin) : null;
  const local = !origin || (!!url && loopback(url.hostname));
  const web = /^https?:\/\//;
  const problems: [boolean, string][] = [
    [!!origin && (url?.origin !== origin || !web.test(origin) || (!local && url.protocol !== "https:")),
      "CIPHERBOUNTY_ORIGIN must be an https origin without a path or trailing slash, such as https://demo.example"],
    [local && !loopback(bind ?? "") && !(origin && header), "CIPHERBOUNTY_BIND " + bindProblem],
    [header ? !/^[\w-]+$/.test(header) : !local, "CIPHERBOUNTY_CLIENT_IP_HEADER " + headerProblem],
    [!origin && !!port && port !== "3097", "PORT must be 3097, unless CIPHERBOUNTY_ORIGIN names the address with another port"],
    ...["CIPHERBOUNTY_RPC", "CIPHERBOUNTY_LOG_RPC"].map((name): [boolean, string] =>
      [!!env[name] && !web.test(env[name]), name + " must start with https:// or http://"]),
    [!!database && !/^(postgres(ql)?:\/\/|socket:|\/)/.test(database), "CIPHERBOUNTY_DATABASE_URL must be a PostgreSQL address"],
  ];
  return problems.filter(([wrong]) => wrong).map(([, text]) => text);
}
