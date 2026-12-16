- Full-gateway visibility uses a live-read bot setting and a browser-safe default-on helper; it gates menu rows only, never gateway availability or settlement.
- Maintenance reads its switch, notice and numeric admin allowlist live before message/callback dispatch; cached settings must not delay customer menu closure, while accepted payment processing stays separate.
- Join-gate admin serialization and bot enforcement share the pure parser with explicit per-chat required/optional modes; only required chats are queried to unlock access.
- Bulk notices reuse the service-only catalogue recipient RPC and shared paced tick; snapshot rich content before sends so user/group delivery is durable and retryable without altering discount pricing.
- Customer alert delivery runs in its own scheduler-called invocation and writes results through one batched checkpoint RPC; Workers cap open connections per invocation, so shared ticks or per-recipient writes throttle Telegram sends.
- Gateway bot checkouts save their deposit snapshot through `gatewayCheckoutSnapshot` (`checkout-snapshot.ts`) so buyer-typed manual info and supplier-required details reach the paid order; hand-built snapshots drop them and the supplier refuses the purchase.
- Product alert keyboards come from the pure `channelProductRow` (`channel-product-buttons.ts`): bot deep link left, public https product page right; shared posts never carry a personal login link.
- Product description/guide/note bodies upgrade plain emoji at render time through the pure `premiumGlyphMap`/`applyPremiumGlyphs` (`premium-glyphs.ts`) built from saved Bot Admin icon settings; stored text and explicit `{ce:}` tokens stay untouched, so supplier sync cannot overwrite the mapping, and one shared per-message budget keeps Telegram's entity limit.
<<<<<<< HEAD
- A product whose bot media is an https image or GIF sends it as `<img>` on top of the details card in one rich message (`attachableProductImage`); video links and Telegram file ids stay a separate native media message.
- A product video/file-id message sits above its card as a separate message; `rememberCardMedia`/`dropCardMedia` pair it with that card in memory and delete it when the card is replaced, so old product media never stays above the next view.
=======
- A product whose bot media is an https image, GIF or MP4 sends it as `<img>`/`<video>` on top of the details card in one rich message (`productMediaTag`); Telegram file ids stay a separate native media message.
>>>>>>> 2845469 (Attach product MP4/GIF inside the details card as one rich message)
