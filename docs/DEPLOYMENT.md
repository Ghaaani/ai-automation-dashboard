# Going online

The demo is online with GitHub Pages: https://ghaaani.github.io/ai-automation-dashboard/. The whole app is not online yet. Its start scripts were run on a local computer in production mode. Plans and limits are from the providers' own pages on 28 December 2026, so look again before you decide.

## First: the demo, free

The demo is only files, so it needs no server, no database and no key. It is the right link for a portfolio.

**GitHub Pages**, free for public repositories:

1. In the repository, open **Settings**, **Pages**, and choose **GitHub Actions** as the source.
2. Open **Actions**, **Demo**, and press **Run workflow**. The address shows when it is done.

**Or Vercel** ([Hobby plan](https://vercel.com/docs/plans/hobby), free, for personal and not commercial use):

1. Import the GitHub repository.
2. Root Directory: `frontend`. Keep "include files outside the root directory" on, because the examples are in `contract`.
3. Build Command: `npm run build:demo`. Output Directory: `dist-demo`.

## Then: the whole app

It needs PHP, a database and a worker that runs all the time, which most free plans do not offer.

**Railway.** Its [Free plan](https://docs.railway.com/pricing/free-plan) lists 5 dollars of use each month, one project and up to three services, and services sleep when nothing happens. That is enough for the three services below, but only for a try. Whether your account gets that plan after its trial shows in your Railway account.

1. **MySQL:** add the database service.
2. **api:** the GitHub repository, Root Directory `/backend`, Pre-Deploy Command `sh railway/init-app.sh`. Give it a public domain.
3. **worker:** the same repository and Root Directory, Custom Start Command `sh railway/run-worker.sh`. It holds two workers and the scheduler.

Variables for **api** and **worker**, the same for both:

| Name | Value |
|---|---|
| `APP_ENV`, `APP_DEBUG` | `production`, `false` |
| `APP_KEY` | Run `php artisan key:generate --show` on your computer. Keep a copy |
| `APP_URL` | The address of **api**, with https |
| `FRONTEND_URLS` | The address of the screens |
| `DB_CONNECTION`, `DB_URL` | `mysql`, `${{MySQL.MYSQL_URL}}` |
| `QUEUE_CONNECTION`, `CACHE_STORE` | `database`, `database` |
| `TRUSTED_PROXIES` | `*` |
| `LOG_CHANNEL` | `stderr` |
| `REGISTRATION_OPEN` | `true`, and `false` once your account exists |

Enter `OPENAI_API_KEY` there too if the server should pay for everybody. Otherwise each person adds a key in Settings.

**The screens:** a second Vercel project from the same repository, Root Directory `frontend`, the normal build command, and `VITE_API_URL` set to the address of **api**.

**Any Linux server** works as well: point the web server at `backend/public`, run `railway/init-app.sh` once per update, and keep `railway/run-worker.sh` alive with systemd or Supervisor.

## Afterwards

1. `https://<api>/up` answers 200.
2. Make an account, run the first example, and see it finish. If it stays on "Queued", look at the worker.
3. Set `REGISTRATION_OPEN=false`.
