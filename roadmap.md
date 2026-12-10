# Roadmap

- [x] USDT amount fingerprint Phase 1 (TRC20 + BEP20) behind the admin switch, OFF by default: atomic unique payable amounts, address scanner (TronGrid / PublicNode with strict re-verification), fee-tolerant single-candidate matching, 24h code quarantine, review queue, bot wallet + bot checkout + connected website deposit + website product orders. 25 new rule/SQL/scanner tests pass; live read-only BEP20 listing verified. No real payment made.
- [ ] Owner: turn the switch on in Admin → Settings → Blockchain USDT and make one small real TRC20 and BEP20 payment; TRC20 scanning could not be exercised in the sandbox (no TronGrid key here).
- [ ] Phase 2 (Bybit UID internal transfers by amount + Bybit Pay tab warning) — waits for owner approval after the Phase 1 report.
- [ ] Email-only website wallet top-ups still use the TxHash flow; move to unique amounts only if the owner asks.

- [x] Add the shared bot/website product buttons beneath Thank You for Your Purchase posts; same-product IDs and Premium icon preserved, masked text/destinations/pacing/receipts unchanged. All 26 focused builder/sender tests pass and preview build OK; no real Telegram sends, so actual Telegram appearance remains unverified.

- [x] Add an admin-only Redeem code sent marker in order cards and table, requiring nonempty redeem/invite input plus a supplier-confirmed waiting reference or completed delivery; do not expose codes or change purchases/payments.
- [ ] Verify the marker on real signed-in admin orders; external unmanaged authentication prevents sandbox sign-in. Publication requires separate permission.

- [x] Add dashboard-only snow caps, icicles and light snowfall across all admin themes, preserving controls, colours, section order and reduced-motion preferences.
- [ ] Verify winter decoration on the owner's signed-in dashboard; user-managed authentication prevents sandbox sign-in. Publication requires separate permission.

- [x] Allow separate Buy available purchases of the same manual product after provider-confirmed acceptance; use Waiting delivery, preserve per-order claims and uncertain/submitted cross-order blocking.
- [ ] Verify repeated manual purchases in the signed-in admin after separately approved publication/spending; external unmanaged authentication prevents sandbox sign-in, no real purchase authorized.

- [x] Allow sold-out supplier watches from 1 piece with one required quantity and two optional descending fallbacks; shared input/server/SQL validation accepts 1–3 choices and completion uses the final configured choice. Provider minimums, single-success claims and existing orders preserved; 85 rule/SQL/adapter regressions pass and preview build OK. No real orders or publication.
- [ ] Verify signed-in 1-piece watch save and real stock-arrival purchase; external unmanaged authentication prevents sandbox sign-in, and real spending/publication need separate permission.

- [x] Audit every gateway (Binance/USDT, Bybit, blockchain, EPS, OxaPay, Stars, wallet, reseller top-up) on bot, website and schedulers; keep all confirmation/delivery work alive after disconnects with per-request background context. Publish and real payment check pending.

- [x] Extend existing five-second sold-out supplier buy watches to all nine configured supplier adapters; preserve paused spending authorization, descending quantities, atomic claims and uncertain-outcome review. Share fresh catalogue reads within each tick, exclude manual/input-required products, enforce provider minimums and single-purchase mode without changing customer checkout. 97 focused/SQL/regression tests pass; preview build OK. No real purchases, saved-order changes or deployment.
- [ ] Verify signed-in save/activate/history and actual stock-arrival delivery after separately approved deployment and supplier-wallet spending; external account access and real-purchase approval required.

- [x] Use server-clock supplier-sync health in the shared admin header and Supplier APIs monitor; preserve existing two/ten-minute boundaries and RLS, report read failures separately. Eight regression tests pass, including 840-minute browser-clock skew; scheduler and snapshot timestamp code reviewed, no stock/order/settings changes or deployment.
- [ ] Verify both sync-health displays in the owner's signed-in admin session; external unmanaged authentication prevents authorized sandbox sign-in.

- [x] Make Main Channel optional while Main Group remains required; shared admin/bot parser persists per-chat required/optional modes, existing channel defaults optional. Tests cover mandatory lock, optional button, serialization and real Verify callback with mocked Telegram. No live sends or deployment; actual Telegram rollout remains unverified until separately approved publication.

- [x] Match bot product references with a saved-fact table, existing bulk-price table and native collapsed About this product containing description, guide and important notes; preserve website/API/prices/purchase actions. Twenty-seven callback/pricing/sender/emoji/catalogue regressions pass; local native-details open/close and readable fallback verified, build OK. Actual Telegram appearance remains unverified; no real sends or deployment.

- [x] Route every new active bulk-discount setup through the existing durable all-user/group rich broadcast queue; preserve Premium icons, pricing and shared paced retries. Eleven new setup/auth/queue/SQL tests and 27 sender/recipient/list regressions pass; isolated SQL verifies 1501 reachable users plus two distinct groups, no page cap, no duplicate recipients and service-only access. Live admin creation/Telegram receipt remains unverified without separately approved deployment/send; no real notifications sent.

- [x] Unify verified website gateway fulfillment: service-only atomic Binance/USDT, EPS/PayKori and OxaPay payment recording; Bybit/chain converge on shared immediate delivery plus bounded existing-tick recovery. Permanent supplier claims prevent concurrent/repeated purchases; partial/unknown/save failure requires review, manual products stay manual. Correct verified admin Paid display and 2-second confirmation refresh for both templates. Thirty-eight new rule/isolated-SQL/gateway-flow tests and payment/wallet/private-delivery regressions pass; fixture pending→completed→saved credentials verified at 1280/393 with no overflow/runtime errors. Existing group/private completion triggers preserved; no real spending, send, historical repair or deployment.
- [ ] Verify deployed real website payment→delivery→private/group receipts and recover ORD-3245700F/ORD-14D980B9 after approved rollout/spending. Blockers: external unmanaged account access, separate deployment and real-purchase permission; those two orders remain pending and untouched. Five pre-existing security findings are unrelated to these service-only RPCs.

- [x] Restore configured bot checkout/deposit gateways by default; admin Bot full gateways switch saves through existing admin authorization, live bot reads avoid stale menu switches. Restricted Website/Wallet/Stars mode and existing gateway availability/website/payment behavior preserved. Nine new menu/live-read tests plus sixteen regressions pass; preview build OK. Real authenticated admin save and live Telegram checks remain unverified (external unmanaged authentication; no send/deployment permission).

- [x] Preserve existing general-group sale and live-update formats for website/bot successful top-ups and deliveries. New verified direct website payments use the same top-up layout with accurate Paid wording (no false wallet credit/delivery claim); only the compatible sender releases them. Existing destination settings, supplier-scoped sale routes and switches remain intact; independent durable receipts, explicit retry_after, six-send budget and uncertain-send review prevent duplicates. Isolated SQL/gateway and mocked two-group sender tests pass; no historical broadcast, real payment/send or deployment.
- [ ] Verify actual paid website flow and both Telegram group receipts after separately approved deployment/payment; no real sends or payment authorized for this task.

- [x] Send completed connected website order summaries and saved credentials to the checkout-authorized Telegram private chat through a service-only completion-triggered queue and shared credential helper. Gateway/in-house, wallet/supplier and admin completion converge; durable claims prevent concurrent/repeated sends, uncertain failures require review without repurchase/debit. Sixteen new rule/SQL/integration tests plus 42 regressions pass; build OK. Live readback confirms RLS enabled, no customer queue/claim access and zero historical queued orders. No real payment, Telegram send or deployment.
- [ ] Verify real Telegram-connected website payment → website delivery → Telegram summary/credentials on the deployed site; requires separate deployment permission, external authenticated account access and an approved real payment.

- [x] Automatically prepare current product Premium emoji artwork on trusted Bot/web admin saves, supplier listing and bounded scheduled reconciliation; live website-only records override obsolete captures across shared Mobile View product placements. Scanned 385 assigned products without failures; all 94 active public products match their current emoji, including 8 previously uncaptured products (3 in-house, 5 supplier). Fifteen new rule/bot-save tests and 45 regressions pass; real eight-product media readback, product→quantity→checkout at 1280/393/320, and dynamic Lottie/video rendering verified without overflow/runtime errors. Prices/stock/payments/Basic/bot messages unchanged; no purchases, sends or publication. Real authenticated admin save on the deployed bot remains unverified pending external account access and separately approved deployment.

- [x] Add a distinct Open Telegram website Premium icon control and restore Telegram-style consent popup with existing connection/confirmation artwork; preserve authorization and all other flows. Thirty icon/security/login tests pass; 1280/393/320 popup, explicit confirmation, failed claim, reconnect, saved-artwork fixtures and shopping exit verified without runtime errors. Actual Telegram authorization/admin save remains blocked by external unmanaged authentication; no publication or live messages.

- [x] Add Website Premium Icons section to Telegram Bot Admin and web Admin Settings; five named controls cover screenshot-marked connection heading/menu/button, consent confirmation and Main Menu. Save public image/video/Lottie artwork server-side into existing storage, render website-only settings with original fallback icons, preserve header arrow and bot/auth/payment behavior. Fourteen new security/editor/media tests and 28 regressions pass; real Telegram static/TGS/video downloads verified; 1280/393/320 saved-media fixtures render all five placements without overflow/runtime errors. No real messages, account authorization, payment or publication.
- [ ] Verify real admin save → website readback in live Telegram/web admin; external unmanaged authentication and separately approved deployment prevent that end-to-end check.

- [x] Add a Telegram-style connect-or-sign-in deposit notice above the customer auth form when opened from Deposit; preserve ordinary login and all payment behavior. Verified auth/home/track Deposit paths and ordinary login exclusion at 1280/393/320 widths, without overflow or runtime errors; password recovery regressions pass. No deposit or publication.

- [x] Add side-by-side Sign in / Sign up links below Guest and Connect Telegram on the Mobile View Start choice screen; each opens its existing form through optional auth mode search. Existing Telegram, guest and authentication behavior unchanged; no publication.

- [x] Native Telegram-style customer sign-in/sign-up/forgot/reset and reseller access pages, with existing TelegramConnect option on customer auth. Mobile-only fallback information cards flattened into message content; Basic/Admin unchanged. Preserved existing signup, recovery, guest name/email checkout and branded order-receipt emails with secure delivery links. Seven recovery/delivery regressions pass; 1280/393/320 forms/navigation, fresh Telegram issuance, eleven public routes, real invalid-login rejection and blocked-send recovery verified without overflow/runtime errors. No purchase, actual email send or publication.
- [ ] Verify successful real signup/email confirmation/password recovery/signed-in checkout and inbox delivery; external unmanaged authentication and no real-send/purchase/deployment permission block these checks. Existing emails contain order summaries and secure tracking links, not a separate completion email containing credentials; no new completion-email pipeline added in this presentation change.

- [x] Native Telegram-style tracking with one order-ID-or-email field; accepts 1042, stored QX references and existing ORD codes, email returns latest 20 matching website orders. Service-only bounded lookup excludes reseller orders; public results expose status only, buyer session/secure link required for product/amount/delivery. Six rules/isolated SQL tests pass; real #4817 status, code/email empty states and 1280/393/320 layouts verified without overflow/runtime errors. Existing buyer links preserved; no purchases or publication.
- [ ] Verify signed-in tracking delivery on the deployed site; external unmanaged authentication and deployment permission remain blockers. Three pre-existing security findings unchanged.

- [x] Keep expired/reused Telegram links in the active Mobile View; fresh bot authorization and shopping/back exits replace the legacy information page. Safe product/quantity/stage destinations survive reload without bearer credentials. Sixteen login/security tests pass; real fresh login issuance, reload, reconnect, back and main-menu paths verified at 1280/393/320 without overflow or runtime errors. No purchase or publication.
- [ ] Verify fresh reconnect after actual Telegram START and signed-in destination readback on the deployed site; external unmanaged authentication and separate deployment permission block this check.

- [x] Preserve selected product, quantity and quantity/checkout/payment-method stage across Telegram consent with bounded same-origin destinations. Seventy bot/login/payment regressions pass; real public product → quantity 5 → checkout and guest payment-method view verified at 1280/393 with no runtime errors or overflow. Basic guest requirements, gateway availability and settlement unchanged; no purchases or publication.
- [ ] Verify successful real Telegram consent → same checkout/payment-method stage; external unmanaged authentication prevents session minting, and live rollout needs separate deployment permission.

- [x] Fix direct product/catalogue URLs to render native Mobile View messages and shared quantity keyboards; preserve first-render catalogue data to prevent hydration mismatch. Account/reseller fallback shells honor Mobile View, Basic/admin unchanged. Product → quantity 2 → checkout and catalogue → detail verified at 393/320/1280 widths with no runtime errors; public customer routes use bot frames/consent, five regressions and build pass. No purchase or publication.
- [ ] Verify signed-in account/deposit/referral/reseller screens and real Telegram consent on the deployed site; external unmanaged authentication prevents authenticated checks, and deployment requires separate permission.

- [x] Preserve selected product destinations across all four bot order website buttons after Telegram consent; canonical slug with UUID fallback, multi-item checkout goes to catalogue. Deposit links explicitly open the existing wallet deposit flow, including Basic template. 53 tests pass; consent/failed authorization/cancel verified at 1280/393 widths without runtime errors; build OK. No purchases, live sends or deployment.
- [ ] Verify successful real Telegram consent → selected product or deposit readback; external unmanaged authentication prevents session minting, and live bot rollout requires separate deployment permission.

- [x] Replace plain website links in all six bot placements with private-sender single-use Telegram consent; deposit links continue to allowlisted /account only after connection. No plain fallback on issuance failure; foreign/group senders cannot mint links. Sixty bot/login/payment regressions pass; real invalid-link rejection and named consent/cancel/failed-claim fixtures verified at 1280/393 widths. No live sends, payments or publication; authenticated live connection remains blocked by external account access and separate deployment permission.

- [x] Add the website-icon Deposit on Website link above bot wallet deposit methods, pointing to the existing website /account wallet/deposit page; payment actions and balance unchanged. No live sends, payments or publication.
- [ ] Verify the wallet website button in live Telegram and a signed-in website account; requires separately approved deployment and external account access.

- [x] Reuse the full-width blue website row and Bot Admin website Premium icon above product detail actions, quantity choices, checkout actions and payment methods. Existing checkout state and gateway behavior preserved; 30 mocked bot/button tests and build pass. No live messages, purchases or publication.
- [ ] Verify the four website rows visually in live Telegram; requires separately approved deployment and real bot interaction.

- [x] Move website order to first home row and add bottom Vendor Application; private-chat seven-step single/multiple wizard, durable idempotent submission, paginated admin review and approved-only supply proposals without automatic listing. RLS remains enabled; approval RPC is service-only after authenticated admin validation. Isolated rules/SQL and bot flow tests pass; build OK.
- [ ] Verify vendor submission → admin approval → supply in real Telegram and signed-in admin; external unmanaged authentication prevents session minting, and live bot rollout requires separate publication permission. Existing three security findings predate this work.

- [x] Add approved private-chat bot-issued single-use website links with named Connect consent, reuse existing linked-account claims and wallet/orders; six security/SQL tests, nineteen mocked bot flow tests and fifteen login/button/payment regressions pass. Real invalid-link rejection plus named consent/cancel/failure fixtures verified at 1280/393/320 widths with no runtime errors or overflow; build OK. No live sends, spending or publication.
- [ ] Verify real Telegram button → consent → authenticated wallet/orders in two browsers; external unmanaged authentication prevents session minting and live rollout requires separate deployment permission. Existing account/profile rules preserved; three pre-existing security findings unchanged.

- [x] Add paid-only Insight admin Retry GET recovery with exact provider reference/history/detail matching and no purchase calls; 31 isolated tests and build pass. Read-only provider checks show candidate #6922 failed with exact $4 debit/refund, no codes, and no returned original reference. ORD-79192548 remains pending; no wallet change, delivery or deployment.
- [ ] Complete ORD-79192548: original purchase identity is missing and candidate provider purchase failed/refunded with no delivery. Requires provider reconciliation and separately approved replacement spending; no blind retry. Authenticated UI/live rollout also requires external access/deployment approval.

- [x] Fix Insight delivery after provider failed/refunded orders: matched real failed orders to exact provider debit/refund evidence through read-only GETs. One bounded deterministic replacement after full refund verification; recover completed readback without another buy; preserve unknown/partial/test review, paid metadata and saved retry references. Adapter/fulfil/regression tests pass; no real purchase, historical repair or deployment.
- [ ] Verify Insight paid checkout and auto-delivery on the deployed bot; requires separate deployment and real-purchase permission. Older pending orders without original references require reconciliation, never blind repurchase.

- [x] Add shared Bot Admin Stars Premium emoji editor through `wal_stars`; mocked real admin save/reset and wallet/checkout readback, disabled-gateway and non-admin protections pass (9 flow + 6 pricing tests), build OK. Website/payment behavior unchanged; no real Telegram sends or deployment.
- [ ] Verify Stars Premium emoji visually in live Telegram after separately approved deployment and actual bot interaction.

- [x] Wallet connect now reuses fresh Telegram login authorization into the existing linked account instead of attempting another account link. Connected name/email prompts removed from Basic/Mobile checkout including EPS/OxaPay; protected hosted-checkout wrappers resolve identity server-side and save user/Telegram ownership. Account checks block early taps and refresh after auth changes. Twenty-five rule/payment/isolated SQL tests pass; desktop/mobile guest and connected hosted UI fixtures have no name/email prompts, overflow or runtime errors; build OK. No real purchases or deployment.
- [ ] Verify real Telegram authorization in two browsers and connected paid checkout readback; external unmanaged authentication and no real-purchase/deployment approval prevent end-to-end checks.

- [x] Match approved Mobile View product message and six two-column bot actions to the reference; full public descriptions/important notes/guides/detail rows use safe React rendering, expandable quotes and eight newly captured exact media. Real Duolingo detail → expand → quantity → existing one-item checkout passes at 1280/393/320, no overflow/broken images/runtime errors, eight media regressions and build pass. Public reader supplies no sold aggregate or bot text overrides, so no sold count is invented; Add to Cart retains website single-item checkout, not a newly built bot cart. Prices, bot and payment behavior unchanged; no purchase/publication.

- [x] Add exact captured bot welcome heading letters/badge, greeting, all eleven menu explanation icons and three community link icons to Mobile View (14 new unique media, existing menu assets reused). Desktop/mobile welcome display and Shop navigation pass with no broken images/overflow/runtime errors; standard header arrow preserved, eight media regressions and build pass. No bot edits, purchase changes or publication.

- [x] Capture 61 exact bot button settings / 45 unique media and apply to Mobile View catalogue navigation, product actions, quantity, checkout, wallet purchase, copy/payment/back/cancel and persistent menu buttons. Unset bot icons retain website fallback (no captured delivery copy/download settings). Desktop/mobile product→quantity and checkout→gateway→TXID verified without placing orders; 45 media HTTP checks, 12 regressions and build pass. No purchase rules, bot settings or publication changed.

- [x] Add approved connected-only checkout wallet payment with displayed bot balance, insufficient/banned gating, session-persisted request identity and service-only atomic debit/ledger/order/own-stock claim; website prices and existing gateways unchanged. Supplier buys use one durable claim and stable order reference; uncertain/partial results stay paid for review, not automatic replay. Eleven rule/isolated SQL tests and six delivery regressions pass; guest hidden/connected callback and mobile/desktop display fixtures pass; build OK. No real purchase or publication.
- [ ] Verify authenticated wallet purchase → confirmation → saved delivery on real account; external unmanaged authentication and no real-purchase approval prevent this check. Live rollout requires separate deployment permission/access.

- [x] Repair category/product/payment Premium media URLs for external hosting: reproduced qorixlab.com asset 404s and switched the shared player to the verified public asset origin with credential-free animation reads. All 216 media return 200, animation CORS passes, eight tests pass, desktop/mobile catalogue and checkout show no broken images or runtime errors; build OK.
- [ ] Release and verify the Premium asset URL fix on qorixlab.com; waits for separate external deployment permission/access. No deployment attempted.

- [x] Add eight captured bot payment Premium media assets to Mobile View checkout and wallet/deposit through a shared renderer; preserve OxaPay artwork and all payment behavior. Real catalogue checkout method→payment display and wallet/deposit display fixtures pass on desktop/mobile with no broken images, overflow or runtime errors; six existing media tests pass. No spending, bot changes or publication; authenticated wallet verification unavailable with external unmanaged authentication.

- [x] Extend Premium icons to all 377 products with saved bot custom emojis, reuse category assets and capture 147 new unique media files. Mobile View product/freebie lists, details, quantity and checkout use the same player; original artwork remains. Nine tests pass; real catalogue list→detail→quantity→checkout display checked at desktop/mobile with no broken images, overflow or runtime errors. No purchase, bot/database changes or publish; future icon edits need another capture.

- [x] Preview-only category Premium emoji experiment: captured 62 exact category mappings / 61 unique Telegram media assets (18 animated), kept saved artwork as fallback, verified category images and navigation on desktop/mobile. No bot settings, product data or deployment changes; future bot-icon edits are not automatically synced in this experiment.

- [x] Restyle supplier buy orders with a desktop table and compact mobile cards; waiting blue, completed green, cancelled red. Presentation-only fixture checks at 1280/390/320 widths confirm table/card switching, no overflow, history/download callbacks and both admin themes; build OK. Authenticated live order page remains unverified because authentication is external unmanaged. No purchase rules, spending or deployment changed.

- [x] Add approved disabled Insight Store supplier and server-only catalogue/cost/balance/idempotent delivery adapter; 15 adapter/regression tests pass and build OK, public provider health succeeds. No real orders, stock import or deployment.
- [ ] Verify Insight Store authenticated catalogue/balance and full paid delivery: awaits owner's API key in Supplier APIs and explicit real-purchase/deployment permission; supplier remains disabled.

- [x] App-owned five-second stock-only watch (no n8n): minutely Cloudflare trigger runs 11 checks on fixed 5s marks; Activate runs an immediate check; purchase sent in the same tick when stock covers a choice. 30 tests pass. Runs only after the live site is redeployed (needs permission).

- [x] Add approved three-choice supplier purchases (50→40→35), single-success completion, attempt counts/history and complete supplier-scoped sold-out search. Additive admin-only migration applied; 39 rules/processor/isolated-SQL tests pass, latest build OK. DigitalCore has seven sold-out rows including Lovable Pro Lite. No real spending or deployment. Signed-in UI verification remains blocked by external unmanaged authentication; fast scheduler remains unavailable as noted below. Three pre-existing security findings unchanged (no-policy RLS info, signed-in definer warning, leaked-password protection disabled).

- [x] Supplier Buy Orders foundation: admin section, supplier/product selection, paused order saving, quantity target, one-time spending confirmation, rounded partial batches (35→30, 25→20, 15→15), no price/balance preflight, DigitalCore documented single-product stock and one-shot bulk purchase adapter, private batch/TXT history, atomic claims and cross-order uncertain-purchase blocking. Twenty focused adapter/rule/isolated-SQL tests pass; latest build OK; unauthenticated monitor returns 401. Additive RLS-protected storage applied; no real purchase or deployment.
- [ ] Redeploy live site so the 5-second watch runs — waits on user permission to publish.
- [ ] Verify signed-in buy-order save/history/TXT and a real charged delivery: external unmanaged authentication prevents authenticated preview checks; live spending/deployment lacks separate permission. Public desktop/mobile login gate checked with zero runtime errors and no overflow.

- [x] Add approved admin Settings Referral Switch (points rewards / profit commission / both off), admin-selected automatic in-house rewards, pending requests with red badge, point reservation/refund, atomic approval/stock and leased saved-credential delivery. Database reads both off; no commissions distributed, real stock claimed, Telegram sends or deployment. 23 focused tests pass; latest build OK. Existing RLS info and leaked-password warning unchanged; reviewed admin RPC is role-gated.
- [ ] Verify signed-in settings save/request approval and deployed Telegram reward delivery; external unmanaged authentication prevents signed-in preview checks and no live send/deployment was approved. Public login gate has zero runtime errors and no mobile overflow.

- [x] Switch lifetime referral commission to 5% of admin net profit (selling price − purchase-time cost × quantity), exact decimals in the ledger and whole cents in the wallet, no commission on zero/negative profit, clawback of exactly what was credited; add bot Referral Commission History (10/page, Prev/Next, page number, empty state) and an admin Referral Commissions screen. 14 focused tests pass, latest build OK; live DB reads rate 5, three ledger columns present, history RPC reachable only by the bot server. Old 298 commissions untouched; no real credit, Telegram send or publish.
- [ ] Verify the new bot screen and admin screen after approved deployment/send: external unmanaged Supabase blocks signed-in preview checks, and no live Telegram send was approved.

- [x] Update approved deposit/QR controls: blue copy/QR/change/cancel/back, green gateway-specific submit ID action in both views; Bot Admin Payment icons now exposes nine shared control emoji editors. Twenty focused/regression tests pass; latest build OK. QR submit invokes the existing TXID prompt without credit or deadline changes. Bybit retains UID/internal Transfer ID, not unsupported Merchant Pay Order ID. No real sends, payments or deployment; actual Telegram appearance remains unverified pending approved deployment.

- [x] Add approved Telegram deposit Copy Address/ID, admin-uploaded address-bound QR and Change Gateway for Binance, Bybit, BEP20/TRC20; show 1 USDT example without changing payment rules. Preserve original QR upload pixels, reject stale address-bound images, verify no credit/deadline mutation in mocked real handlers. 28 focused/regression tests pass; latest build OK. No live sends or deployment.
- [ ] Verify signed-in QR upload/save and actual Telegram appearance after approved deployment; external unmanaged authentication blocks signed-in preview checks and no live-send/deployment approval exists. Admin sign-in screen loads with zero browser runtime errors.

- [x] Merge Binance history and reconciliation into the default first USDT & Gateways tab, followed by Bybit and existing gateways; remove standalone navigation and redirect old Binance link. Existing reads/search/refresh/history retained, no payment/balance changes; latest build OK. Signed-in live tab checks unavailable with external unmanaged authentication.

- [x] Enforce approved 30-minute deadlines with database guards, atomic wallet settlement, no submission extension and derived admin Expired states; close existing unfinished attempts through 08:18 UTC. Screenshot attempt reads expired; no old Pending remains, balances unchanged. Existing minutely verification schedule now runs SQL expiry without another schedule.
- [x] Reserve 1,564 historical keys including known submitted IDs, stored confirmed chain transfers, EPS/OxaPay references and incoming provider evidence (178 Binance keys, 34 Bybit keys read). No fabricated IDs or false payment verification.
- [x] Validate 63 focused/regression tests, latest build OK, six deadline/atomic-credit SQL tests; existing minutely schedule reports succeeded with zero overdue Pending. No real credit or publication.
- [ ] Full external history completeness and deployed end-to-end verification: Binance history helper returns only first 100 Pay/1000 deposit rows; unsubmitted self-custody transfers absent from stored ledger require complete provider history. Signed-in admin requires external unmanaged session; new application safeguards await approved deployment. Pre-existing no-policy RLS info is unrelated and unchanged.

- [x] Block all 718 distinct known TXIDs on Binance Pay, Bybit and blockchain USDT records through 2026-11-13 08:04 UTC, without wallet credit or deposit/order completion changes; 665 Binance, 38 Bybit, 15 BEP20, no submitted TRC20 IDs. Historical register preserves cutoff and prevents Binance case-variant reuse; EPS/OxaPay and TXID-less records unchanged. Wallet totals read back unchanged.
- [x] Superseded by approved closure and receiving-provider evidence import above; no fabricated IDs or false verified/completed status applied.

- [x] Inspect existing Binance/Bybit/blockchain payment history and duplicate-TXID protection without changing payments or balances.
- [x] Add approved paginated submitted-attempt visibility and audited no-credit manual reconciliation for Binance Pay, Bybit and TRC20/BEP20. Admin-authorized deposit lock/unique ID reservation, Binance alias/case handling and legacy deposit-credit guard; other gateways unchanged. Isolated SQL and gateway regressions pass; no real credit, manual verification, Telegram send or deployment.
- [ ] Verify signed-in admin review/confirmation and real deployed payment reconciliation; blocked by external unmanaged authentication and no-real-payment/deployment permission. Full blockchain wallet history and the cause of reported missed payments remain unverified.

- [x] Add personal special-price removal alerts for users and linked resellers with atomic admin-only removal/queue, shared save lock, snapshot recheck and Bot Admin configurable removal icons. Isolated SQL validates selected recipient, duplicate prevention, stale/unauthorized rejection and rollback; helper regressions pass. Additive RPC applied; no real prices removed, Telegram send or publish.
- [ ] Verify removal notices in the signed-in admin and live Telegram after approved deployment; blocked by external unmanaged authentication and no-real-send instruction.

- [x] Add approved personal special-price notices for bot users and Telegram-linked resellers with atomic save/queue, existing paced retry ledger and Bot Admin Premium emoji setup. 33 focused/regression tests pass; latest build OK. Additive service-only RPC applied; no existing prices/balances changed, real send or publish.
- [ ] Verify special-price notices visually in Telegram and through signed-in admin save after approved deployment; blocked by no-real-send instruction and external unmanaged authentication. Atomic SQL concurrency/rollback not live exercised; mocked save and all nine real emoji handlers verified.

- [x] Replace Quick actions with the approved bold QORIX STORE MENU and Shop • Wallet • Orders • Support subtitle; expose both icons in Bot Admin. 21 focused/regression tests pass; latest build OK. Preview only; actual Telegram appearance remains unverified without approved deployment/send.

- [x] Add a dedicated Telegram Bot Admin “Start & welcome emojis” screen covering welcome/header, menu and three community links through existing verified editors; 13 start/admin and 7 payment-icon regressions pass, latest build OK. Preview only; live Telegram appearance awaits approved deployment.

- [x] Approved preview-only Telegram start: short welcome/menu explanations and three real community links, full account/wallet/referral tables and copy control in Profile, bot-admin editable Premium icons; ordinary HTML avoids rich-table negotiation on start, existing deferred payment sweep preserved. 28 focused mocked/regression tests pass; latest build OK. No publish, database changes or real Telegram send.
- [x] Fold in Prime Labs reference: QORIX-branded welcome and bot/web-admin editable start description including the owner's “100% authentic” wording; other shop links and unsupported fully-automated/best-price claims not copied.
- [ ] Verify this compact start and Profile tables visually and measure live opening speed in Telegram after owner-approved deployment; blocked by preview-only/no-real-message instruction. Bot-admin icon/description save and reset verified only through mocked real handlers; signed-in external admin page not verified.

- [x] Approved API safe hardening: controlled JSON/limit/read errors, no ambiguous supplier write fallback, explicit retry classification, confirmed order-locked completion/readback and immutable new-order terminal/financial state; docs updated. 36 reseller + 10 in-house/webhook tests pass; additive narrow SQL applied, no historical writes or publish.
- [ ] Full API certification blocked: 10 historical duplicate reference/type groups need owner-approved reconciliation before legacy adjustment/unique rules; shared wallet lock-order changes need isolated multi-session validation (local PostgreSQL startup failed due missing runtime extension); supplier partial-unit contracts and old admin/retry compatibility need supplier evidence. Deep scan still running; signed-in paid end-to-end requires owner approval/external account access. No historical repair or live paid test.

- [x] Owner-rule safe reseller purchase changes: pre-debit stock/balance checks, order-locked transfer/refund, retained terminal failed and no-refund cancelled/expired rows, explicit supplier rejection, docs and 27 reseller + 5 in-house tests; build OK, preview docs verified, no live orders/publish. Additive database migrations applied, old records untouched.
- [ ] Owner-rule conflicts: unknown supplier outcomes need reconciliation rather than assumed refunds; legacy bot preorder/admin cancellation refunds and legacy reseller recovery retained under STOP instruction. No paid-manual reseller expiry path exists; no endpoint/timer invented. Live paid-order/panel check requires owner-approved purchase and external account access.

- [x] Phase 1 safe subset: retain cancelled in-house/manual failures, neutral HTTP 409, refunded projection and debit-race amounts; document API limits and explicit supplier exception; isolated reseller suites and preview docs verified without live purchases/deployment.
- [x] Phase 1 supplier-auto refund safety superseded by owner-rule RPC/refund and terminal guards; explicit rejections refund, unknown outcomes remain pending for reconciliation.

- [x] Audit Telegram Business documentation, existing @QORIX3_bot source/backend and safe product/order data integration; prepare an approval plan without changing tickets, shop or live connections.
- [x] Receive plan approval, link Online's existing Telegram connection and verify live identity as @QORIX3_bot; getWebhookInfo confirms unchanged qorixlab.com webhook and four existing update subscriptions. No customer messages sent or webhook changed.
- [ ] Implement personal-inbox Business AI, human takeover and per-chat controls; compatibility gate blocked: live getMe reports can_connect_to_business=false. Owner must enable Business Mode in BotFather, then verify account Business connection/rights. Backend hosted settings and AI validity remain unverified; no app code or schema changed.

- [x] Add Category Products and admin-selected Top Selling Products price-list modes, paginated active catalogue, supplier filters, separate saved editable copy, premium emojis and community link fields. Update-group URL is unknown and remains empty, not invented.
- [x] Queue preview-only product-list broadcasts through the existing durable sender with atomic idempotent user/group receipts, service-only progress aggregates and admin-wide completion popup; no real broadcast sent.
- [x] Run 32 focused/regression tests independently (mock isolation required); latest build OK and service-only RPC grants verified.
- [ ] Verify signed-in admin generate/save/queue/readback and actual Telegram appearance after deployment; blocked by external unmanaged authentication and blank local preview with a pre-existing shop/order-access import-protection error. User must supply the update-group link; no real customer messages sent.

- [x] Present approved Telegram wallet history in rich tables with separate ledger/payment-attempt pages, gateway/status/date, refresh and pagination; sender-private scoped projections preserve balances and verification. 24 focused/regression tests pass, build OK; no real messages/payments sent.
- [ ] Verify wallet tables visually in the deployed Telegram bot; blocked by external deployment and actual Telegram interaction. Mocked callback navigation/status readback passes.

- [x] Repair Telegram-admin broadcasts: persist native text/entities with idempotent source-message identity in the existing all-contactable recipient ledger, bounded shared sender and atomic message tracking; 29 focused/regression tests pass, SQL rollback verifies complete audience/idempotency/state preservation and service-only grants. No real broadcast sent; build OK.
- [ ] Verify deployed Telegram-admin text/Premium broadcast and native appearance; blocked by external Cloudflare deployment and actual admin Telegram interaction. Mocked callback → submitted text → queue → drain verified; transactional test rows rolled back.

- [x] Add per-product customer-alert switches, price/flash fan-out and bot-admin price enqueue, independently of admin/group settings; existing products default ON.
- [x] Add exact queue aggregates, 50-row pending pages, refresh and individual/all cancellation preserving sent history; waves recheck cancellation. 18 tests pass plus rolled-back SQL rules for all eight notice kinds, all contactable recipients and cancellation; build OK. No real alerts deleted or sent.
- [ ] Verify signed-in product switch save/readback, pending-list delete and deployed bot delivery; blocked by external unmanaged admin authentication and external deployment. Browser confirms sign-in gate without runtime errors.

- [x] Add shared Bybit/TRC20/BEP20 Premium emoji editors to Bot Admin Payment icons, preserving gateway switches and payment handlers; mocked admin save/reset and wallet/checkout readback verified without real payments.
- [ ] Verify new gateway emoji appearance in live Telegram after external deployment; requires deployment and user interaction in the actual bot. No gateway activated or real payment attempted.

- [x] Replace TRON connector gateway reads with direct TronGrid requests authenticated by the server-only TRONGRID_API_KEY; reject redirects and preserve settlement, network availability and Bybit/BEP20 paths.
- [ ] Verify direct TronGrid connection on external Cloudflare deployment; requires user-added TRONGRID_API_KEY, deployment and admin Test connection. No payment option activated.

- [x] Add approved self-custody TRC20/BEP20 USDT TXID verification for Telegram wallet/checkout and website, admin receiving address/check/save controls and free-provider notices. TronGrid solidified and free BNB Chain canonical finalized reads succeed; both gateway rows remain disabled and empty. 23 new focused/mocked tests and 19 Binance/Bybit regressions pass; latest build OK, public checkout opens without runtime errors. Service-only atomic chain claims and RLS checked; existing Binance paths unchanged.
- [ ] Verify signed-in Blockchain USDT settings save/readback and real payment/delivery after deployment. Blocked by external unmanaged admin authentication, user-provided receiving addresses, external deployment and user-approved real transfer; none activated or transferred.
- [ ] Full address-wide incoming/outgoing history remains outside TXID-only delivery: free BSC public RPC disables wallet log queries; a capable free indexer/provider is required. Current admin list shows customer-submitted verified transfer checks, not complete wallet history.

- [x] Add retail Bybit Pay UID/internal-transfer to Telegram wallet/product checkout and website, dedicated admin settings/UID verification, secure project secrets, exact payment matching and service-only atomic settlement. API deposit/account probes succeed with a read-only key; 30 focused/mocked flow and regression tests pass, latest build OK; browser shows admin sign-in with no runtime errors. Binance remains intact.
- [ ] Activate and verify live Bybit payments: admin must enter receiving UID, Verify connection and enable/save; blocked by external unmanaged admin authentication and external bot/site deployment. Real paid checkout/delivery requires user approval and actual transfer; no merchant QR or blockchain integration included. Credential values are entered through the secure project form, not stored in admin database fields.

- [x] Add category name editing and typed serial positioning with clear arrows; five ordering/validation tests pass and latest build OK. Name-only saves preserve category metadata.
- [ ] Verify category rename and serial save/readback in the signed-in admin; blocked by external unmanaged authentication.

- [x] Render the approved Telegram welcome as native ACCOUNT/WALLET/REFERRALS tables with configured premium emojis, existing inline/persistent buttons and a brief Join Community footer. Eleven focused sender/emoji/contact/navigation tests pass; latest build OK. No real customer messages sent.
- [ ] Verify native welcome table appearance in the deployed Telegram bot; requires deployment and an actual /start interaction, which cannot be visually verified through the web preview.

- [x] Add the shared previous/DarkPan admin selector in the header and login with browser persistence and route-scoped root tokens. Seven focused tests pass; live login switch, reload, 1122/390 layouts and storefront isolation pass with no runtime errors; latest build OK. Signed-in management pages remain unverified because external unmanaged authentication is unavailable.

- [x] Unify admin cards, typography, controls and body-mounted popups through one router-scoped DarkPan token set; storefront/reseller themes and business rules unchanged. Latest build OK; login at 390/1122/1280 widths has no overflow, isolated real Dialog/Select controls open/select/close with matching fonts/colors and no runtime errors; 2 sales and 5 retry tests pass.
- [ ] Verify every signed-in admin page and real product/order/ticket popup with live data; blocked by external unmanaged authentication. Current checks cover login and isolated UI controls, not authenticated management flows.

- [x] Prepare standalone admin-login/panel + complete Telegram bot source export under /tmp without modifying the live shop; explicit portable Vite/Nitro config builds, TypeScript passes and regression tests pass. Include safe manual admin bootstrap, fresh-project environment template, migrations/prerequisite DDL and separate authenticated scheduler setup. Fresh database replay and live admin/bot/payment checks require the new project's credentials/deployment and are documented in the ZIP.

- [x] Move the supplier API wallet cards to the very end of the dashboard scroll, keeping their card look, shared supplier colours and phone/desktop grid; a top rule separates them from the product counters. Build OK; signed-in visual check still blocked by external unmanaged authentication (browser shows Sign in).


- [x] Show every order as its own clearly separated card on phone and computer, with a Cards/Table toggle remembered between visits; card styles come from shared admin-order utilities and the dark theme keeps its deep blue/gold accent. Build and served CSS verified; signed-in UI check still blocked by external unmanaged authentication.

- [x] Add reseller forgot-password request and public recovery page without profile changes; 4 focused tests pass, browser verifies request with mocked email API and real missing-link rejection, build OK. Login/recovery stay open during maintenance.
- [ ] Verify real reseller recovery email and password update after deployment; blocked by external unmanaged authentication and unverified Supabase sender/redirect settings. Allow https://qorixlab.com/reset-password (and each preview origin's /reset-password) in Supabase Auth Redirect URLs; no real recovery email or password change attempted.

- [x] Target free 30-recipient/second pacing using six starts every 200 ms; fast claims expanded to 300 while preserving the shared lease. Seven focused tests pass and build OK. Paid broadcasts remain disabled; external deployment and measured live throughput remain blocked as listed below.

- [x] Clear unsent stock/product requests accumulated before 2026-10-25 09:41 UTC; readback confirms zero old waiting recipients. Preserve orders, balances, inventory and delivered history. Add service-only fast claim, shared lease, six-send paced waves, runtime-budget release and Telegram retry_after; six focused tests pass, build OK.
- [ ] Deploy and verify accelerated customer notices on qorixlab.com (explicitly requested 2026-10-25 10:01 UTC). Blocked: Cloudflare credentials are absent, Wrangler reports unauthenticated, and no workspace connection is available. The external schedule previously returned ten sends; no real stock/order created for testing.

- [x] Repair approved all-customer stock/product notifications: independent service-only recipient ledger, bounded fan-out and transient retry; subscriptions complete only after actual restock delivery; database snapshots retain removed products and counter triggers cover stock depletion/delete. Ten focused tests pass independently; RLS and claim grants checked.
- [ ] Verify all-customer notices on the deployed Telegram bot after the accelerated sender is deployed; qorixlab.com now sends customer notices but its previous ten-per-tick cap still causes delay. Requires external deployment and a real product/stock transition; no fake inventory or historical mass broadcast created.

- [x] Hide completed in-house Retry and allow it only for paid pending or blocked/failed automatic deliveries; 10 focused eligibility/retry tests pass and build OK. Signed-in order UI verification is blocked by external unmanaged account access (browser shows Sign in).

- [x] Correct global Telegram user statistics and paginate all users; track confirmed block/unblock, stopped and deactivated states separately from admin bans, with unknown historical states preserved. Database confirms 1,708 members and $248.67 total wallet; RLS stays enabled and contact writes are service-role-only.
- [x] Verify all 1,708 rows across pages, conservative evidence classification, actual mocked sender persistence and existing delivery/catalogue/live/product-list paths: 16 tests pass; build OK, no real messages sent.
- [ ] Verify signed-in Users totals/status display and live Telegram transitions after deployment (blocked by external unmanaged account access and live bot interaction; current browser shows sign-in).

- [x] Generate sequential product-list batches and send only the previewed batch; 8 focused tests pass (40 then 30 of 70, larger catalogues, group/user delivery, oversized rejection), build OK; no real messages sent.
- [ ] Confirm sequential generation and premium emoji rendering in signed-in admin/live Telegram (blocked by external unmanaged authentication and an approved live broadcast).

- [x] Replace the live purchase Buy Now cart with the exact purchased product's premium icon, keeping a plain button when absent; 12 focused tests pass, including the mocked scheduled sender for bot/website/reseller and retry after icon lookup failure; build OK, no real orders/messages sent.
- [ ] Confirm the product premium emoji on a new live channel purchase post (requires deployment and an actual Telegram sale; existing posts are unchanged).
- [x] Supplier sync now writes stock-only patches for existing products: name, description, important note, quick guide, image and detail rows are never overwritten, so bot-admin text edits survive every sync; 3 focused tests pass, build pending live verify.
- [ ] Verify a supplier product edited in the bot admin keeps its texts after the next scheduled supplier sync (requires live deployment and a real sync run).
- [x] Reseller API sales (api_bot/api_website) now appear in the live update channel as masked "New Purchase!" posts with Reseller Balance label; trigger updated via migration, 8 live-update tests pass.
- [x] Add the approved English community invitation and group/channel links to the Telegram welcome message; mocked home callback renders both clickable links and preserves quick actions; 27 category/favorites regressions pass; no real messages sent.
- [ ] Verify the English community invitation in the live Telegram chat (requires deployment and live Telegram access).

- [x] Show all active Telegram categories even without stock; show active sold-out products in red only inside valid categories, keeping favorites and All Products available-only; 27 focused tests cover rules and mocked real bot callbacks, build OK; no real messages or orders sent.
- [ ] Verify empty categories and red sold-out buttons in the deployed Telegram chat (requires deployment and live Telegram access).

- [ ] Verify a new real EPS bot checkout: record starting wallet balance, match the verified EPS payment to its original order, confirm stock delivery and no net extra wallet charge (requires the user's real payment and Telegram receipt; do not simulate success or repair historical orders).

- [x] Show every bot-visible available product in paginated favorites, with Gemini first, Lovable ascending credits next, and other brands grouped; retain distinct same-name products and existing prices/categories. Catalogue and stock reads are paginated; 25 focused tests pass and build OK.
- [x] Give Muse AI its own favorites group right after Lovable and before all other brands, so newly added Gemini Pro stays with the Gemini group first; 20 focused tests pass in the file.
- [ ] Verify all-products favorites and Next/Previous in the deployed Telegram chat (requires deployment and live Telegram access; no messages or orders sent).

- [x] Reorder all 55 existing Telegram favorites with Gemini first, Lovable next in ascending credit quantity, and other products afterward; database readback and 13 focused tests verify membership, prices and stock are unchanged. Shared sorting keeps future selections grouped on save and display.

- [x] Add paid-only in-house Retry using atomic stock/order fulfillment, without another debit or duplicate stock claims; scheduled bot recovery and EPS website delivery share its order lock.
- [x] Run 20 focused retry/payment/delivery regressions; verify service-role-only execution and build OK. #2362 remains cancelled/unpaid; no real delivery attempted.
- [ ] Verify signed-in admin Retry and real customer delivery (blocked by external unmanaged authentication and approved real delivery/deployment); transactional stock-shortage rollback not exercised against real inventory.

- [x] Fix approved EPS bot IPN routing, fee-free credit, snapshot-based late checkout settlement and explicit order timezones; preserve historical balances and deliveries.
- [x] Run 26 focused payment regressions and public endpoint checks; atomic settlement/expiry are service-role-only and RLS remains enabled.
- [ ] Verify the corrected full paid delivery on the deployed bot (requires deployment and an approved real payment); existing #2360/#2362 statuses and wallet balance are not repaired by this change.

- [x] Add in-house account extraction with quantity, original TXT export, two separate confirmation popups and atomic deletion of only the exported unsold accounts.
- [x] Verify extraction rules and database security: nine focused tests pass; both atomic RPCs reject anon/authenticated direct execution; no real stock exported or deleted.
- [ ] Verify the full export/delete flow with a signed-in admin (blocked by external unmanaged authentication).

- [x] Re-audit reported supplier payload exposure; storefront responses contain no private supplier fields, reseller projection already excludes IDs, and raw reseller stock/debit diagnostics are now replaced by safe errors. Product content and payment/order rules are unchanged.
- [x] Verify public response and database access regressions: 14 focused tests pass, both anonymous reseller product requests return 401, RLS remains enabled, database linter and build pass.
- [ ] Verify this update with a signed-in reseller and on the deployed site (blocked by external unmanaged authentication and deployment; no real orders placed).

- [x] Add admin-selected Telegram top products below the unchanged Shop category grid; four focused tests pass, build OK, no real orders. Admin page remains sign-in gated.
- [ ] Verify top-product saving with a signed-in admin and live Telegram display (requires external Supabase account access and deployment).
- [x] Show each product's supplier as its own colour chip in the Top Products list, with a colour legend; shared hue helpers plus three focused tests pass, build OK.
- [x] Make the supplier chips a filter (All / each supplier / In-house) with per-chip counts, combined with the search box; four focused tests pass, build OK.
- [ ] Confirm the supplier colour chips in the signed-in admin Top Products page (requires external Supabase admin access; no session can be minted here).

- [x] Complete charged own-stock reseller order #1611 without another debit; verified one $1.30 debit and authenticated API returns completed with one delivery item.
- [x] Make charged own-stock fulfilment atomic and include safe recovery in the existing notify schedule; repeat live call changes nothing, 17 focused tests pass, API docs updated.
- [ ] Verify charged reseller recovery on the production schedule after deployment (requires deployment); Vibex has no webhook, so its website must read GET /orders/:id to receive delivery.

- [x] Keep product descriptions, details and images unchanged; restrict this audit to supplier credentials/endpoints and unauthorized spending.
- [x] Audit supplier identity exposure across visitor, user, reseller, bot and API paths; propose verified security fixes for approval.
- [x] Apply approved supplier privacy and endpoint hardening; 26 focused tests, unauthenticated endpoint rejection, admin-policy preservation and database linter pass without real purchases.
- [ ] Verify supplier endpoint hardening with signed-in customer/reseller accounts and on the published deployment (requires external Supabase account access and deployment).
- [x] Close public supplier metadata exposure; anonymous access tests, storefront/product/SEO responses and database linter pass without real purchases.
- [ ] Verify the privacy update on the published site and signed-in reseller account (requires deployment and external Supabase account access).

- [x] Make Telegram quantity buttons (quantity picker and checkout "Change quantity") blue by default and expose them as their own admin colour slot.
- [x] Make the bot's payment-method buttons blue through the existing Wallet & payment colour slot, keeping Back red.


- [x] Add enabled OxaPay to Telegram product checkout and expose its shared Premium icon in Bot Admin payment settings; focused payment/icon tests pass without a real payment.


- [x] Add reference-based Binance and OxaPay checkout logo artwork; verify selection and layout without creating a real order.

- [x] Fix enabled OxaPay visibility in the bot using current gateway settings, without changing other payment methods.
- [x] Add the approved crypto label and bot-admin Premium icon support; verify focused tests.
- [ ] Verify OxaPay visibility and icon on the published bot (requires deployment and live bot access).

- [x] Remove Binance unique extra amounts and require exact USDT amount plus verified ID.
- [x] Show immediate professional English verification status after ID submission.
- [x] Add a thank-you and invitation after successful Telegram delivery; run focused tests.
- [ ] Verify the updated Binance payment and delivery messages on the live bot (requires deployment and an approved real payment).

- [x] Separate scheduled Telegram delivery from supplier polling in the existing 15-second tick, with bounded text-only sends and unlimited durable retries.
- [ ] Verify the bounded alert sender against the published Telegram bot after deployment (requires deployment).

- [x] Verify 15-second supplier sync reaches qorixlab.com successfully
- [x] Ensure only already-ON products send restock and low-stock alerts to group and bot
- [x] Normalize Vexoran, Canboso, and MailReader stock identifiers/counts
- [x] Treat products omitted from a complete supplier catalogue as sold out
- [x] Keep failed Telegram alerts queued and deliver channel/bot independently
- [x] Verify live supplier sync state, queue/log, TypeScript check, and build
- [ ] Verify the corrected Telegram delivery after the next Cloudflare deployment
- [x] Attempt website-admin stock alert delivery immediately after queuing, using the service-role sender while preserving scheduled retries.
- [ ] Verify a new website-admin stock upload reaches Telegram after deployment (requires a real upload and deployment; do not create test inventory).
- [x] Load all paginated Bot Admin settings so EPS does not fall back to legacy Pay Kori after 1,000 rows
- [x] Fix immediate Premium Emoji refresh and add separate MFS/Card icon slots for EPS payment rows
- [x] Prevent duplicate stock alerts across overlapping sync requests
- [x] Alert below 5 units (4 or fewer), while keeping sold-out transitions distinct
- [x] Refresh open storefront stock automatically
- [x] Bound Telegram fan-out and persist progress across automatic runs
- [x] Batch listed-product updates to stay below Cloudflare request limits
- [x] Add a Cloudflare scheduled fallback so stock and prices refresh without admin clicks- [x] Send up to 6 stock cards per supplier per run and drain all four suppliers in parallel
- [x] Retry stalled alert claims after 45s instead of 120s
- [x] Announce admin-added products and admin-removed products to channel + bot DMs
- [x] Deliver queued Telegram alerts before catalogue polling on every tick
- [x] Queue stock/price events before the snapshot write so no transition is lost
- [x] Announce real price changes (drop by default, rises optional)
- [x] Retry alerts with exponential backoff and drop after 8 failures with a log
- [x] Admin auto-sync health panel (last run, waiting alerts, recent delivery log)
- [x] Cut over supplier alerts to a clean live-only baseline and purge all historical queues/logs
- [x] Stop treating temporarily omitted catalogue rows as sold out/restocked
- [x] Serialize each supplier's cron/webhook sync and deduplicate admin alerts by transition
- [x] Checkpoint each Telegram channel/DM recipient before sending so worker retries cannot duplicate supplier alerts

- [x] Qamify (api.qamify.site) reseller API audit: full product details synced (description verbatim, Total sold / Max per order / Units per item), reseller-private fields hidden, details now shown in bot card too, multi-item delivery verified live (order RA-6BB7CFD5E9, 2 items).

- [x] Vexoran API audit: service products (no stock tracking) no longer show sold out, bulk delivery split into one entry per unit, push webhook receiver /api/public/suppliers/webhook + admin "Realtime" button.

## Supplier audit — MailReader (done 2026-09-06)
- Verified live against docs: Bearer auth, ?action=products/balance/order, 23 products mapped.
- Fixed bug: products without bulk_discounts got min_qty=0 (false ?? 1 → false); now falls back to 1.
- detailsFromRaw maps description + delivery_instruction (guide) + delivery_media (image); no supplier images sent, uploaded images preserved.
- splitBulkDelivery verified for MailReader newline-joined multi-item delivery (1 line per unit & blank-line blocks).
- DB verified: 4 active site products with images/desc/guide; catalogue 25 rows; stock syncing.
- tsgo + build OK.

## Supplier API parity audits
- [x] Qamify — endpoints/auth/details/delivery verified
- [x] Vexoran — service stock, delivery split, push webhook receiver + admin Realtime button
- [x] MailReader — min_qty default fix, 23 products live-verified
- [x] Canboso (FatBunny Hub) — 217 products live-verified; emoji slug guard; customer_email forwarded for slot products
- [x] Create an order ID at gateway checkout, auto-fail unpaid orders after 30 minutes, and let admin mark paid or refund the paid amount to the wallet
- [x] Use supplier cost—not customer selling price—for supplier-wallet checks on every fulfilment path
- [x] Add a persistent blue Telegram bottom menu for Products, Deposit, and My Orders with configurable Premium Emoji icons



- [x] Move supplier API balances to the very top of the dashboard as a compact strip (2 columns on phones, 5 on wide screens), keeping each supplier's shared colour and red text for empty/failed balances; build OK and the phone/desktop strip layout verified in an isolated render.
- [ ] Confirm the compact supplier balance strip in the signed-in dashboard (blocked by external unmanaged authentication — no session can be minted here).
- [x] Hide the Supplier API wallets card and its balance polling from the admin Orders page; dashboard wallet cards unchanged. Build OK; signed-in Orders view not checked because the project uses external unmanaged authentication.

- [x] Telegram Stars payment (bot only): default 77 stars/USD, min 1 star, checkout + deposit
- [x] Match Mobile View's post-Start card to the Telegram bot: configured banner, real connected-account profile rows, copyable values/invite link, configured community buttons; preserve menu, checkout and payment behavior. Guest view invents no balances or IDs. Eight focused tests pass; mobile/desktop banner, complete card, community links, Connect and Shop flows verified with no overflow/runtime errors. No deployment.
- [ ] Verify the post-Start card with a real connected Telegram account; blocked by external unmanaged authentication, which cannot mint an authorized sandbox session. The authenticated data path is code-reviewed but not browser-verified.

- [x] Reseller API Qamify-style: additive idempotency/qty/cents/paging/health fields (old fields kept); per-product buyer input fields (admin editor, API discovery + validation before charge, admin order view).
- [x] Add EPS and OxaPay hosted deposits to email-only website wallets, preserving direct product checkout, 30-minute verification and one-time credit. Five hosted-topup tests plus 53 related gateway/wallet/deadline regressions pass; mobile fixture verifies both methods, EPS BDT conversion and hosted redirects without runtime errors or real orders.
- [ ] Verify a real EPS/OxaPay email-wallet deposit after approved deployment and real-payment permission; no live payment or publication attempted.
- [x] Add selectable Classic/Simple Telegram Shop, direct single-product buttons, multi-plan tables and category banner uploads; preserve checkout and Classic default. Fresh switch reads allow immediate rollback; 25 focused/regression tests pass and build OK.
- [ ] Verify Simple Shop in real Telegram and category banner upload in signed-in admin; blocked by unavailable external-managed login and no approved deployment. No real orders or Telegram sends performed.
- [x] Put in-stock products and categories first in Classic and Simple Shop; keep sold-out/empty categories red at the bottom, preserve admin serial within each stock group, and apply the same partition to selected top/vault products. Twenty-eight focused tests and typecheck pass; checkout, prices, stock and payment rules unchanged.
- [ ] Verify the stock-first ordering visually in the deployed Telegram bot; requires separately approved publication and real bot interaction. No live message or deployment performed.
- [x] Make the shared Product list/Category/Top Selling/New Products Open the shop button blue with a Bot Admin Premium emoji slot; remove the duplicate plain 🆕 from new-product titles while preserving all other list formatting. Forty-nine focused/regression tests and typecheck pass; latest build OK, no real broadcast or publication.
- [ ] Verify the configured Premium button artwork and New Products title in signed-in admin and live Telegram; blocked by external unmanaged authentication and no approved live broadcast/deployment.
- [x] Hide every product belonging to a disabled supplier across website, Telegram, carts/direct links, product broadcasts and reseller API; preserve in-house products and restore supplier products when re-enabled without changing price, stock or order rules. Live database migration, browser checks with disabled/enabled supplier products, focused regressions and typecheck pass; no real orders or broadcasts.
- [ ] Verify disabled-supplier behaviour in live Telegram and reseller API after separately approved deployment; external managed authentication and live Telegram access are unavailable here, and no publication has been performed.

## TechSell Pro supplier — 2026-11-29
- [x] Add TechSell Pro (`https://bot.techsellpro.com/api_v1.php`) as a disabled supplier with its X-API-KEY/query-action API dialect; preserve supplier privacy and all order/payment rules.
- [x] Test balance, catalogue and idempotent-order parsing without spending money or importing products by default; 69 focused/regression tests and typecheck pass, including in-progress status readback without another purchase.
- [x] Full API key is saved in the admin-only supplier settings and the supplier is enabled; no credential value was read or exposed.
- [x] Import all 34 TechSell Pro products into the admin supplier catalogue; all remain unlisted with zero store products, as catalogue import does not approve storefront listing.
- [x] Use the user-supplied conversion rate of 1 USD = 100 INR; corrected the interrupted first import's 34 unlisted catalogue costs from their raw INR payloads and verified zero mismatches. Seventy focused/regression tests and typecheck pass.

## Telegram category price tables — 2026-11-29
- [x] Show category plans with product Premium icons, price and stock in the same bordered table in Classic and Simple; reuse category banners/descriptions and preserve existing buttons, availability and checkout.
- [x] Verify category and rich-message regressions without real orders or live Telegram sends; 19 tests pass and preview build OK.
- [ ] Verify appearance in real Telegram after separately approved publication; blocked by no publication/send permission.

## OxaPay interrupted supplier delivery — 2026-12-01
- [x] Protect verified OxaPay webhook/return settlement with existing background execution and awaited fallback; preserve payment/price/deadline rules. Unsigned local callback returns 401.
- [x] Recover saved Lojinha supplier attempts through documented reference GET and detail GET only (no purchase POST); check matching reference, quantity and complete delivery. Paid-only retry, conditional save and no send on save failure/concurrent cancellation verified; 82 focused/regression tests pass independently with mocked supplier/Telegram. No historical repair, real spending, messages or deployment.
- [ ] Verify live payment/delivery after separately approved publication and real spending; blocked by deployment/payment permission and external authenticated access. Historical orders remain untouched.
- [x] Keep EPS IPN, bot/website return and scheduled EPS rechecks running in the background after the reply so a closed page or early-closing connection cannot stop the purchase/delivery mid-way; prices, payment rules and the 30-minute limit unchanged. Five new background tests pass; publish and a real EPS order check remain.

## Supplier products that need buyer details (Qamify v1.4) — 2026-12-05
- [x] Read the supplier's required buyer fields on sync/listing, collect and validate them before any charge on bot, website (all payment methods) and reseller API, and send them with the supplier order; unlimited-stock products no longer show as sold out.
- [x] Paid-and-queued supplier orders wait instead of failing: scheduled GET-only readback delivers once or refunds once (reseller balance, bot wallet, website wallet; guest website orders notify the admin). Admin Retry on such an order only re-reads it.
- [x] Buy Orders: "New buy order" and "Buy available" ask the admin for the required details, save them on the order and show a waiting purchase until the supplier delivers or refunds. Fourteen new rule tests plus supplier/reseller/website regressions pass; six bot test files fail exactly as before this change.
- [ ] Verify with a real Qamify order (for example the 0.01 "API Manual Delivery Test" product) and in the signed-in admin/bot after separately approved publication; no real purchase, product edit or publication was made. Linked products receive their fields on the first supplier sync after publication.

- [x] Supplier-waiting orders: completion post to General Chat for bot + reseller orders (once, through the live event queue)
- [x] Supplier-waiting orders: masked "Order received – processing" post to General Chat and Thank You group on submit (one `processing:<order>` queue event). Not yet seen in the real groups.

- [x] Admin Settings → Security: change password with the current password, optional authenticator 2-step verification, code step on admin sign-in. Not yet tried on the live server; server-side lock for a session without the code step is not built.
