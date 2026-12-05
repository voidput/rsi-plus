# RSI+ Privacy Policy

_Last updated: 2026-11-20_

RSI+ is a browser extension that improves the Roberts Space Industries website (Spectrum, hangar, buyback, pledge store). It runs entirely in your browser. There is no RSI+ server, account, or analytics. It talks only to RSI, and to StarOrg Tools if you connect it. The optional Issue Council integration reads RSI's Issue Council pages you open and sends nothing anywhere. The optional integration for The Impound reads that store's public listings while you browse it and sends it nothing about you.

## What the extension accesses

- **Roberts Space Industries (robertsspaceindustries.com) — the only site it talks to unless you turn on an integration below.** Your RSI session cookie (`Rsi-Token`, read so the background can call Spectrum's API on your behalf, exactly as the site does), Spectrum threads, channels, replies and your friends list, your hangar, buyback and store-credit pages, the public pledge-store catalog, and the public funding statistics, and the public Loaner Ship Matrix article on RSI's support site (support.robertsspaceindustries.com, fetched with no cookies). Used to track what you have read, mute and watch things, manage friend requests, list and value your pledges, plan CCU chains and paint buybacks, and notify you.
- **Account switcher (optional, off until you turn it on in Settings):** *Save this login* copies your RSI cookies into the extension's storage so you can switch between your own accounts. Nothing is saved unless you press it; *Forget* deletes it.
- **Star Citizen Wiki links:** the globe next to a ship or item name is an ordinary link to starcitizen.tools that opens only when you click it. RSI+ makes no request to the wiki and sends it nothing (it knows which pages exist from a list of page titles bundled with the extension); the link carries only the ship or item name (never a custom ship name).
- **Public citizen pages (optional):** *Load all orgs* on the Friends tab reads your friends' public RSI profile pages to show their organisations.
- **Org lookup (hub → Org lookup):** when you look up a player or an organisation, RSI+ reads that public RSI citizen page, organisation page or member list (for a player, also the public page of their main organisation), as your browser would if you opened it, and keeps the result for 24 hours so a repeat lookup makes no request. If an organisation posted a Discord invite on its public page, the lookup shows it as an ordinary link that opens only when you click it; RSI+ makes no request to Discord. You can tag players and organisations (hostile, caution, neutral, friendly, ally) and add notes and labels; your tags are shown to you on Spectrum replies and in Friends, using what is already stored (no request is made for that). The tags, notes and looked-up pages stay in the extension's local storage on this device. RSI+ never sends them anywhere and nobody you tag is told. You can also note an organisation you suspect a player belongs to (for example behind a hidden membership). That is your own guess, shown to you as *suspected* with a question mark, and stored and handled like your tags. *Export* writes your tags and suspected memberships to a file on your computer, which you may share yourself; *Import* reads such a file.
- **StarOrg Tools (optional, off until you turn it on and press Connect):** Settings → Integrations → StarOrg Tools. You choose the site: production (`starorg.tools`) or the dev site (`dev.starorg.tools`), and every request goes only to the site you connected to. Connected, RSI+ sends your RSI handle and ship list there, and nothing else from RSI. Nothing is sent until you press Connect. The card's *What is sent* list names the same fields as below, and its *Preview* button shows the exact list a send would contain, built in your browser without sending anything (it refuses whatever a send would refuse, with the same message).
  - *Connect* asks your browser for permission to reach the site you chose (`starorg.tools` or `dev.starorg.tools`; on Firefox also for the optional data-collection categories "personally identifying information" and "website content"), then opens StarOrg's own sign-in (Discord). RSI+ never sees your Discord or StarOrg password; it keeps the StarOrg sign-in token in the extension's local storage on this device (never in browser sync), for up to 90 days. If you cancel the sign-in or it fails, the permission is given back.
  - **Every request RSI+ makes to StarOrg Tools.** Your RSI cookies and RSI session never go to StarOrg Tools. The sign-in (1) is an ordinary StarOrg / Discord page in the browser's sign-in window, so StarOrg's and Discord's own cookies work there as when you visit those sites. Requests 2–5 are sent by RSI+ with no cookies at all; after sign-in, the StarOrg sign-in token is what identifies you. Your browser adds its usual headers, such as its user agent.
    1. *Sign-in* — `GET /api/auth/extension/login`, opened in the browser's sign-in window, with three values: a one-time PKCE challenge, the method name `S256` and the extension's redirect address. The page is StarOrg's own; what you enter there goes to StarOrg and Discord, never to RSI+.
    2. *Sign-in exchange* — `POST /api/auth/extension/exchange` with the one-time code StarOrg handed back and the matching PKCE verifier. No RSI data. StarOrg answers with the token and who it knows you as (Discord id, username, RSI handle and how sure StarOrg is that it is yours: unverified, *RSI+ linked* or *Verified+*); there is no separate "who am I" request.
    3. *Send hangar* — `PUT /api/fleet/hangar/sync` with the token and the ship list below.
    4. *Sync status* — `GET /api/fleet/hangar/sync` with the token only, no body: only while the StarOrg Tools card is on screen and connected (when it opens, and after each send), to show when StarOrg last received your hangar and the handle's verification level.
    5. *Sign-out* — `POST /api/auth/logout` with the token only, no body: on *Disconnect*, when you turn the *StarOrg Tools* switch off, and if you turn it off while the sign-in window is open.
  - **Verification level.** The card shows the level StarOrg Tools gives your RSI handle (it comes back with the sign-in, a send and the sync status; RSI+ sends nothing extra for it): *unverified*, *RSI+ linked* (StarOrg knows the handle from RSI+ sends; this is not proof that the account is yours) or *Verified+* (StarOrg's own check of a code in your RSI profile bio). *Get Verified+* is an ordinary link to StarOrg Tools' verification page. RSI+ never reads or changes your RSI bio.
  - **What a send contains**, field by field (the HangarXPLOR fleet format):
    - `format` — always `hangarxplor/1`.
    - `client` — `rsi-plus/` and the RSI+ version.
    - `rsi_handle` — your RSI handle: the one logged in on RSI. Only a hangar read while that same handle was logged in is sent.
    - `exported_at` — when the list was built (UTC date and time).
    - `rows` — one row per ship: each ship hull in your hangar's pledges, and each copy of a ship you added on *My ships* (bought or earned in the game); at most 500 per send. Each row holds:
      - `ship_code` — a code for the ship model, e.g. `AEGS_Avenger_Titan`.
      - `ship_name` — the name you gave that ship in your hangar, else the ship model. In a pack, each ship carries only its own name.
      - `name` — the ship model, e.g. `Avenger Titan`.
      - `manufacturer_code` / `manufacturer_name` — the maker, e.g. `AEGS` / `Aegis Dynamics` (empty if unknown).
      - `lti`, `warbond` — whether the pledge has lifetime insurance / was a warbond (`false` for in-game ships).
      - `insurance` — the insurance term the pledge lists, e.g. `LTI` or `120 mo`; left out when it lists none, and for in-game ships.
      - `entity_type` — always `ship`.
      - `pledge_id` — the RSI pledge number the ship is in (empty for in-game ships).
      - `pledge_name` — the pledge's title, or `In-game (bought)` / `In-game (earned)`.
      - `pledge_cost` — **always empty.** Pledge values are never sent.
      - `acquired` — `pledge` for a hangar ship, `game` for one from *My ships*.
  - **Never sent to StarOrg Tools:** pledge values, pledge dates, store credit, buyback, orders or billing, the rest of a pledge's contents (paints, gear, upgrades — only ship hulls), whether a pledge is giftable or meltable, your labels, wishlist, CCU chains or paint plans, Spectrum or friends, your RSI display name or avatar, other saved logins, your RSI session or RSI cookies.
  - When it is sent: when you press *Send hangar now*, or, with *Auto-sync* on, after each full hangar load, and once a week, when RSI+ re-reads your hangar from RSI and sends it if your ship list changed since the last successful send (not in passive mode). Screenshare mode hides things on screen only; it does not change what is sent.
  - *Disconnect* signs the token out on StarOrg Tools, deletes it from the extension and removes the permission (on Firefox, the data-collection categories too). Chromium only: if an incognito window is also connected (it signs in separately), the shared permission stays until that one disconnects too. The ships already sent stay in your StarOrg Tools hangar until you remove them there, under StarOrg Tools' own privacy policy.

- **Issue Council (optional, off until you turn it on):** Settings → Integrations → Issue Council asks your browser for access to `issue-council.robertsspaceindustries.com` (RSI's own site; turning it off gives the access back). With it, RSI+ reads the Issue Council pages you open in a tab — issue codes, titles, statuses, contribution counts, which issues you reported, contributed to or follow, and the ids of Activity Feed entries — to mark what is new and notify you about issues you track. It also keeps a draft of the *Report new issue* form while you type it, your own notes on issues, a short history of each tracked issue's status and contribution count, and which Spectrum threads mention an issue code or were linked to one by you. RSI+ makes no requests of its own to the Issue Council, never reads or uses your Issue Council login, and never sends any of this anywhere: it stays in the extension's local storage on this device.

- **The Impound (optional, off until you turn it on):** Settings → Integrations → The Impound asks your browser for access to `theimpound.com`, a third-party ship resale store that is not part of RSI or RSI+ (turning it off gives the access back). With it, on the store pages you open, RSI+ shows RSI's own price and the markup next to each listing, marks ships, upgrades and items you already own, and adds filters and sorting.
  - **What RSI+ reads there:** the listings on the page and the store's public product data (titles, product codes, prices, stock), the same data the store's own pages load. *Whole collection* reads every page of the collection you are looking at. These requests carry no cookies. Your browser adds its usual headers, such as its user agent, and the store sees your IP address, as it does whenever you visit it.
  - **What is sent to The Impound:** nothing about you. No RSI handle, hangar, prices you paid, RSI cookies or RSI session. The owned marks and RSI prices are worked out in your browser from the hangar and catalog already stored there.
  - **What the store's page can see:** RSI+ draws its marks and tables inside closed shadow roots: the store's scripts can't open them or read their attributes, and RSI+ puts no account data in the store's own page as text, attributes or class names. Closed roots don't stop a page script from searching the visible text (`window.find`), so everything that comes from your account — owned marks and counts, what you paid, pledge names, buyback names, ids and prices, and the rows of the *Whole collection* table — is drawn as CSS generated content, which that search doesn't match. For an upgrade sold from several ships, the plain price line always shows the cheapest one; the one you can apply, from a ship you own, is drawn the same hidden way. Each line from your account is one line tall, cut short with "…" when it doesn't fit, and takes no part in the box's width, and the page's own styles (spacing, fonts) don't reach inside RSI+'s boxes, so measuring a box doesn't give the length of a pledge name or an amount. These points are tested in Chromium against a page that restyles RSI+'s boxes; they are not tested in Firefox, or with Windows or macOS fonts. What the page can still observe:
    - that RSI+ added a box next to a listing, and how tall it is: the number of lines tells whether there is an owned mark, a "you paid" line, a buyback line or an upgrade you can apply (on small previews, the number of these, also by width), though not what they say. On the product page, the same for the owned and paid lines, and whether the "load your hangar" hint is there;
    - the cards RSI+ fades (*Dim owned*, on by default) or hides (filters such as *Hide owned*), the toolbar's "shown of total" count, and the order of the cards when you sort by price or markup (an upgrade's price follows the ship you own), all of which follow what you own;
    - that you point at or click RSI+'s boxes;
    - RSI+'s public text (RSI prices and markups of each listing's cheapest option, deal and "not on RSI" notes, the toolbar), which it can search for;
    - the pictures the *Whole collection* table loads, for the rows your filters keep (with *Owned only*, the things you own). In Chromium these requests did not show up to the page's scripts, but a service worker the store installs could see them (not tested).

    Screenshare mode also masks your amounts and pledge and buyback names there; until you open the RSI+ hub or popup once after installing or updating, they are masked there either way.
  - **Never touched:** the store's cart, checkout, account or login. RSI+ buys nothing and adds nothing to a cart there.
  - **Stored:** the product data read (public) and your toolbar choices, in the extension's local storage on this device.
  - The Impound has its own terms and privacy policy for your visit to its site. RSI+ is not affiliated with it.

## Where data is stored

All data — settings, read marks, mutes, watches, friends snapshots, cached hangar / buyback / catalog pages, CCU chains, paint plans, saved logins, Issue Council notes, Org lookup tags and lookups, The Impound's product data — is stored in your browser's extension storage on your device (settings and the wishlist may sync through your browser's own account sync, if you have it on). Nothing is sent anywhere except to robertsspaceindustries.com, and only to do what you asked for — and, if you connect it, your ship list to StarOrg Tools as described above. With The Impound turned on, RSI+ also asks that store for its public product data, with nothing about you in the request.

## What is not done

- No data is sold, shared, or transferred to third parties. The one exception is your own choice: the ship list you send to StarOrg Tools after connecting it.
- No tracking, analytics, or advertising.
- No remote code is loaded.
- Nothing is bought, melted, or sent on RSI without you clicking RSI's own button. *Add to cart* puts items in your RSI cart; checkout stays on RSI.

## Removal

Uninstalling the extension deletes all its stored data (saved logins and the StarOrg Tools token included). Logging out on RSI invalidates the session the extension used.

## Contact

Open an issue at <https://github.com/voidput/rsi-plus/issues>.
