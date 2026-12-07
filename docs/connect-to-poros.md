# Connect your dashboard to Poros

Poros is where people sign in and open dashboards. Once your dashboard is behind Poros:

- **Poros** signs people in and decides **who may open** your dashboard.
- **Your dashboard** has no login of its own any more, and keeps **everything else**: its
  roles, its admin pages, its data. Someone who is an admin in your dashboard today is still
  its admin after the move.

You do most of it with Claude Code. Claude changes the code, then walks you through Poros
screen by screen. This page is the same flow, for reading.

## What you need

- Your dashboard's repository (made from the DAI templates) and Claude Code.
- The **Maintainer** role in Poros. Not a Maintainer yet? Ask a Poros Admin.
- Poros comes twice, and the two know nothing of each other: a dashboard is added, and given
  access, in each one.

  | | Address |
  |---|---|
  | Staging | <https://poros-staging.paradev.io> |
  | Production | <https://poros.pti-cosmetics.com> |

## The whole flow

| # | Step | Who | Where |
|---|---|---|---|
| 1 | Change the code | Claude, with you | Your repository |
| 2 | Add the dashboard to Poros as a Draft | You | Poros › Explore |
| 3 | Give people access | You (as the dashboard's owner) | Poros › Access |
| 4 | Deploy, then check and go Live | You, with the DAI Platform team for the settings | Your pipeline, then Poros |
| 5 | Go to production | You, after security testing | Production Poros ("Going to production") |

### 1. Let Claude change the code

Open Claude Code in your repository and type:

```text
connect this dashboard to Poros
```

Claude removes the old login, makes the app check Poros's sign-in on every request, adds the
security header, proves it works on your machine, and gives you the **three values** Poros
asks for:

| Poros asks for | Example |
|---|---|
| Path | `ct-manuf` (the address becomes `poros-staging.paradev.io/ct-manuf/`) |
| Service in the cluster | `control-tower-manufacture-staging-svc.ct-manufaktur.svc.cluster.local:3000` |
| Health path | `/healthz` |

Review the changes Claude made and open a merge request as usual. **Do not merge yet if your
dashboard is already online with its own login**: see "Already online?" below.

### 2. Add the dashboard to Poros

1. Open Poros › **Explore** (in the sidebar).
2. Open the **collection** it belongs in (listed in the sidebar too). None fits? **New** ›
   **Collection**, give it a name, **Create collection**. You become its owner; add a second
   owner so it is never stuck.
3. In the collection: **New** › **Dashboard**.
4. Fill in **Name**, **Description** (needed before it can go Live), **Path**, **Service in the
   cluster** and **Health path** with Claude's values. **Save**.

It is now a **Draft**: only its owners, the collection's owners and Poros Admins see it.

Not moved to Poros yet, still running on Vercel or elsewhere? Put its address in
**Temporary link** instead of the Service and health path. It goes **Live** with only a
description and works like any dashboard: access is set in step 3, and **Open dashboard**
takes the people you let in to that address. Clear the link once the Poros version is
deployed (the Poros checks in step 4 must pass then). Poros guards the way in through Poros,
not that address itself: keep its own protection on until then.

### 3. Give people access

On the dashboard's page in Poros › **Access**, pick what fits:

- **Import CSV**: a file of work emails, for example your dashboard's current users.
- **Add people**: type work emails, one per line.
- **Add to an access group**: a whole team at once.
- **Everyone signed in**: only for dashboards with nothing sensitive.

People can be added before they have ever signed in to Poros. Their roles inside your
dashboard stay as they are: nothing about roles goes into Poros.

### 4. Deploy, check and go Live

1. Check that the DAI Platform team has put the Poros settings in your dashboard's staging
   ConfigMap ("What to ask the DAI Platform team"). Without them the new version cannot
   start. Then merge your merge request to `staging` and wait for the deploy.
2. In Poros, open the dashboard › **Edit dashboard** › **Check again**. Both Poros checks
   (**Service reachable** and **Health check**) must be green.
3. **Visibility** › **Live** › **Save**. If Live is greyed out, Poros says what is still
   missing.

Done: people open it at `poros-staging.paradev.io/<path>/`. Anyone without access can ask
for it from Poros, and you approve on **Access** › **Requests**.

## Going to production

Production Poros (<https://poros.pti-cosmetics.com>) is a separate Poros, with its own list of
dashboards and its own access. Nothing you did on staging carries over. Only this differs:

1. **Ready?** The dashboard works on staging and has passed security testing for this release.
   Ask Claude "is this dashboard ready for production behind Poros?": it goes through the
   **Before production** list with you.
2. **Production settings.** The DAI Platform team puts the production values in your
   dashboard's production ConfigMap (table below).
3. **Add it to production Poros.** Steps 2 and 3 again, on <https://poros.pti-cosmetics.com>,
   with the **production** Service address. Ask Claude: "what do I fill in on production
   Poros?" (no `-staging` in it, and the production namespace). Give access again too, for
   example by importing the same CSV file.
4. **Deploy.** Merge `staging` into `main`, then run the production pipeline (it waits for you).
5. **Check again** and **Live**, on production Poros.

Done: people open it at `poros.pti-cosmetics.com/<path>/`.

## Already online with its own login?

Then **order matters**, because the moment the new version is deployed, the old login is gone:

1. Do steps 1, 2 and 3 first. The Draft and the access are ready while the old login keeps
   working. Do **not** merge yet.
2. Agree a time with the DAI Platform team, outside working hours.
3. Then, in one go: the Platform team puts the Poros settings in the ConfigMap › merge and
   deploy › in Poros, **Check again** and set **Live** › the Platform team deletes the
   dashboard's old Ingress (its own address on the Poros host).

Staging and production each get their own switch-over, at their own agreed time.

Between deploying and deleting that Ingress, everyone gets "not signed in" errors on your
dashboard. Keep that gap to a few minutes.

## What to ask the DAI Platform team

Only these, for each environment (staging first, production later). Everything else you do
yourself.

| When | Ask for |
|---|---|
| Before the Poros version of your dashboard is deployed | The **Poros settings** below in your dashboard's ConfigMap. For a new dashboard, put them in its Deployment Request |
| Your dashboard runs in a **new namespace** | Add the namespace to that Poros's allow-list, and allow traffic from namespace `poros` into it (NetworkPolicy). Also in the Deployment Request for the namespace |
| Your dashboard is **already online with its own login** | At the switch-over: the Poros settings, then delete its old Ingress (above) |

The Poros settings:

| Setting | Staging | Production |
|---|---|---|
| `SIGN_IN` | `poros` | `poros` |
| `PLATFORM_ISSUER` | `https://poros-staging.paradev.io` | `https://poros.pti-cosmetics.com` |
| `PLATFORM_JWKS_URL` | `https://poros-staging.paradev.io/.well-known/jwks.json` | `https://poros.pti-cosmetics.com/.well-known/jwks.json` |
| `PLATFORM_AUDIENCE` | Your path, e.g. `ct-manuf` | The same path |

`SIGN_IN` is for dashboards made from the DAI templates; Claude tells you the exact names if
yours differs. Poros shows the same values on **Edit dashboard** › **Send to the developer**.
Once the switch-over is done, the old Microsoft sign-in settings (`AZURE_*`, `AUTH_*`) can be
removed from the ConfigMap and Secret.

## Something wrong?

| You see | What it means | What to do |
|---|---|---|
| "Poros may not contact this address" | The namespace is not on Poros's allow-list | Ask the Platform team (above) |
| **Service reachable**: No response | Wrong address or port, or traffic is blocked | Ask Claude to check the address; if it is right, ask the Platform team about the NetworkPolicy |
| **Health check**: Not 200 | The health path is wrong, or the app is not running | Ask Claude "what is my dashboard's health path?" |
| Path: **Taken** | Another dashboard already uses that path | Pick another path, then tell Claude so it rebuilds with it |
| **New** › Dashboard is greyed out | You are not an owner of that collection | Ask one of the collection's owners to add you, or make your own collection |
| No **New** button at all | You are not a Maintainer | Ask a Poros Admin |
| The dashboard opens but keeps saying you are not signed in | The app does not accept Poros's sign-in yet | Ask Claude to run its Poros check on your repository |
| **Live** is greyed out | Something is missing | Poros lists it: the Poros checks or a description |

## More detail

The technical side (code per stack, running without Poros on your machine, the security
rules) is in `.claude/skills/connect-to-poros/` in your repository. Claude reads it for you.
