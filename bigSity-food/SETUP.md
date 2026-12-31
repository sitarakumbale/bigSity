# Putting bigSity online

Two free accounts, about 20 minutes. You do the sign-ups; I do the rest.

| What | Service | Cost |
|---|---|---|
| Shared database + sign-in | Supabase | Free plan |
| Hosting (the link you open on your phones) | GitHub Pages | Free (public repository) |

Since this is a personal app, consider signing up with a personal email rather than a work one.

---

## Part 1: Supabase (the shared database)

1. Go to **supabase.com** and sign up.
2. Click **New project**.
   - Name: `bigSity`
   - Database password: let it generate one and save it in your password manager. The app never needs it.
   - Region: **East US** (closest to Boston).
   - Wait a minute or two while it sets up.
3. Create the tables: open **SQL Editor** (left sidebar), then **New query**. Paste in the whole file
   `bigSity/bigSity-food/supabase/schema.sql`, then click **Run**. You should see "Success. No rows returned."
   Then run `bigSity/bigSity-food/supabase/one-list.sql` the same way (it makes bigSity one shared list for the two of you).
   For photos, also run `bigSity/bigSity-food/supabase/photos.sql` the same way (a private photo folder for the two of you; friends with the view-only link see photos only while sharing is on).
   Only run `schema.sql` once. If the app later says the database "isn't fully set up" or "permission denied", run just `supabase/grants.sql` the same way (it's safe to repeat).
4. Turn off email confirmation, so sign-in doesn't depend on emails:
   **Authentication**, then **Sign In / Providers**, then **Email**. Switch **Confirm email** off and save.
5. Get the two connection values: **Project Settings**, then **API** (on newer projects, **API Keys**). Copy:
   - **Project URL** (looks like `https://abcdefgh.supabase.co`)
   - The **anon / public** key (newer projects call it the **publishable** key, starting `sb_publishable_`)

   Never share the **service_role** or **secret** key. The app doesn't use it, and it can bypass every rule.
6. Send me those two values, and I'll put them in `app/js/config.js`. They're safe to be public: the database rules decide who can see what.

**After you and your partner have both made accounts:** go to **Authentication**, then **Settings** (or **Sign In / Providers**), and switch **Allow new users to sign up** off. That way nobody else can create an account on your project.

---

## Part 2: GitHub Pages (the hosting)

This goes on your **personal** GitHub account, not your work one. This computer's GitHub tool is currently signed in to your work account, so the steps below add your personal account alongside it without signing the work one out.

1. If you don't have a personal GitHub account yet, sign up at **github.com** (a private or incognito browser window keeps it separate from your work sign-in).
2. Add your personal account to the GitHub tool on this computer:

   ```powershell
   gh auth login
   ```

   - Choose **GitHub.com**, then **HTTPS**, then **Login with a web browser**.
   - It shows an 8-character code. **Before you approve anything**, open **github.com/login/device** in a **private/incognito window**, sign in with your **personal** account, and enter the code there. (If you use your normal browser window, it may approve your *work* account instead.)
3. Tell me it's done and your personal GitHub username. I'll then:
   - confirm the tool is using your personal account,
   - create a repository called **bigSity** under your personal account (bigSity-food lives inside it, with room for bigSity-events),
   - label the changes with your personal account's private GitHub address (not your work email),
   - tie this one folder to your personal account, so your work repositories aren't affected,
   - switch on GitHub Pages and publish.
4. **Switch back to your work account by December 31**, once we're done making changes. Until then, the GitHub tool on this computer uses your personal account. If you need it for work before that, switch back and forth with:

   ```powershell
   gh auth switch
   ```
   - The repository has to be **public** for free hosting. That means anyone could read the *code*, but not your data: your places, ratings and accounts live in Supabase behind sign-in.
4. About a minute later the app is live at:
   `https://<your-github-username>.github.io/bigSity/`

After that, every change I push goes live automatically in about a minute.

---

## Part 3: On your phones

1. Open the link above.
   - **iPhone:** in Safari, tap **Share**, then **Add to Home Screen**.
   - **Android:** in Chrome, tap the **⋮** menu, then **Install app** (or **Add to Home screen**).
2. Open bigSity from the home screen and tap **New here? Create an account**.
3. Enter your first name and tap **Join the list**. That's it: there's one shared list, and you're in it.
4. **Your partner:** opens the same link and creates their own account. They're added to your list automatically (two people max).
5. If you added places on your computer before this, the app offers to bring them into the shared list the first time you sign in there.

## Sharing with friends

In **Settings**, then **Share with friends**, turn on the friends' link and copy it. Friends can see your places, ratings and dishes (not your notes) without an account, and can't change anything. **Make a new link** stops the old one from working, and **Turn off** disables it entirely.
