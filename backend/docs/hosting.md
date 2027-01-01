# Put Hushbug online

These steps run the demo at `https://hushbug.zorvolabs.xyz` on an Ubuntu server that already has Docker, Nginx and Certbot. The files are in [`hosting/`](../../hosting). [Operating the demo](operations.md) explains each setting, the limits and the failure log.

```text
visitor -> Nginx (HTTPS, limits per address) -> app on 127.0.0.1:3097 -> PostgreSQL in Docker
```

Only Nginx listens to the internet. PostgreSQL has no port on the server. The app trusts the visitor's address that Nginx sends, so never publish port 3097.

## First deploy

1. At the DNS provider of `zorvolabs.xyz`, add an `A` record named `hushbug` with the server's IPv4 address. Wait until `dig +short hushbug.zorvolabs.xyz` prints it.
2. On the server, get the code and create the settings. The second command writes a random database password.

   ```sh
   git clone https://github.com/zakyirsyaad/cypherbounty.git ~/apps/hushbug && cd ~/apps/hushbug/hosting
   (umask 077; sed "s/^HUSHBUG_DB_PASSWORD=.*/HUSHBUG_DB_PASSWORD=$(openssl rand -hex 24)/" .env.example > .env)
   ```

   PostgreSQL keeps the password from its first start. Changing `.env` later doesn't change it in the database.
3. Build and start. The `migrate` service applies the migrations and stops, then the app starts.

   ```sh
   docker compose up -d --build --wait app
   ```
4. Load the demo data, see [below](#demo-data).
5. Add the site to Nginx and request the certificate. Certbot adds the HTTPS part and the redirect to the installed copy. Test before each reload, because other sites share this Nginx.

   ```sh
   sudo cp nginx.conf /etc/nginx/sites-available/hushbug.zorvolabs.xyz
   sudo ln -s /etc/nginx/sites-available/hushbug.zorvolabs.xyz /etc/nginx/sites-enabled/
   sudo nginx -t && sudo systemctl reload nginx
   sudo certbot --nginx -d hushbug.zorvolabs.xyz
   ```
6. Check the result from another network:

   - `/` shows the home page.
   - `/api/programs` lists the programs, so the app reaches the database.
   - The program page of **CipherBounty Browser** shows **Open**, so the app reaches BSC Testnet.
   - **Log in** with a wallet works, so the origin and the address header are right.
   - `curl -sI https://hushbug.zorvolabs.xyz | grep -i strict-transport` prints a line, so Certbot kept the security header.
   - `curl -m 5 http://<server IP>:3097` fails.

## Demo data

**To keep the Browser program open for reports, move the local database.** Its triager key and the customer's approval exist only there. The dump holds public keys, policies, chain events and encrypted synthetic reports. It has no private report key and no plaintext.

On the computer that holds the database, with `npm run web:db` running:

```sh
pg_dump -h ~/.local/share/cipherbounty/web-db -p 5497 -d postgres -n cipherbounty -Fc -f hushbug-local.dump
scp hushbug-local.dump <server>:
```

On the server, run `hosting/restore.sh ~/hushbug-local.dump` to check the dump, then the same command with `--switch` to use it. The switch ends all logins. The previous data stays in the schema `cipherbounty_before_<time>` until you drop it.

**To start without reports,** seed the public metadata instead. Every program then waits for its triager to register a key.

```sh
docker compose run --rm migrate npm run web:seed:v3
docker compose run --rm migrate npm run web:seed:release
```

## Backup

`hosting/backup.sh` writes a dump to `~/backups/hushbug`, reads the whole dump back and deletes dumps older than 14 days. Run it once by hand, which also creates the folder for the log. Then run it every night with `crontab -e`:

```text
30 19 * * * $HOME/apps/hushbug/hosting/backup.sh >> $HOME/backups/hushbug.log 2>&1
```

The dumps stay on the same server, so copy one elsewhere from time to time. A report you delete stays in the dumps for up to 14 days. Practise a restore with `hosting/restore.sh <file>`. Without `--switch` it loads the dump in a transaction, prints the row counts and undoes everything.

## Use Supabase for the database

The app can use a Supabase project instead of the PostgreSQL in Docker. Supabase then stores the same data: public keys, policies, sessions and encrypted reports. It can't open the reports.

1. Create a project in the region closest to the server. Turn off the Data API, because the app connects to PostgreSQL directly. The app's tables are in the schema `cipherbounty`, which that API doesn't expose by default.
2. On the server, run `hosting/supabase.sh`. It asks for the **Session pooler** address and the project's database password, creates the role `hushbug` and writes `hosting/.env.supabase`. It doesn't save the project's password.
3. Move the data with `hosting/switch-database.sh .env.supabase`. It stops the app, makes a backup, loads it into Supabase and starts the app again, which takes about a minute. If a step fails, the app goes on with the database in Docker.

The old settings stay in `hosting/.env.previous`, and the database in Docker keeps the data from before the move. `hosting/switch-database.sh .env.previous` goes back and takes newer reports along.

Connections use TLS, and [`supabase-root-2021.crt`](../../hosting/supabase-root-2021.crt) is the only authority they accept. It expires on 26 April 2031. Supabase pauses a free project after about a week with little activity, and the app then answers 503 until you resume it in the dashboard. Free projects have no backups of their own, so keep the nightly `hosting/backup.sh`.

## Update and roll back

```sh
cd ~/apps/hushbug && hosting/backup.sh
git pull --ff-only
docker compose -f hosting/compose.yaml up -d --build --wait app
```

The app is offline for a few seconds during the switch. To go back, check out the earlier commit with `git switch --detach <commit>` and run the last command again. Run `git switch main` before the next update. If the newer version had a new migration, also restore the backup from before the update.

If you change `hosting/nginx.conf`, edit the installed copy by hand, because Certbot has changed it.

## Look for problems

| Command, in `hosting/` | Shows |
| --- | --- |
| `docker compose ps` | Whether the app and the database are healthy |
| `docker compose logs --tail 50 app` | Wrong settings at the start, and one line per failed request with its `reference` |
| `docker compose logs migrate` | Why the app didn't start after an update |
| `docker stats --no-stream` | Memory. The app may use 1 GB and PostgreSQL 512 MB |

Every API request returns 503 with `CIPHERBOUNTY_CLIENT_IP_HEADER` in the log: Nginx doesn't send `X-Real-IP`. Sign-in returns 403: `HUSHBUG_ORIGIN` differs from the address in the browser.

`docker compose down -v` deletes the database in Docker. Use `docker compose stop` to take the app offline.
