# First-party prelaunch service information

25 Dec 2026. Real browser audit of VelShop authentication found Terms and
Privacy links still targeting velnox.live. The connected Cloudflare account
returned no matching velnox.live zone. No ownership claim is made about that
domain outside this account, and no external site was opened.

The original Android privacy setting also incorrectly said that only local
theme/language/preferences were stored and that nothing was sent off-device,
despite verified shared account and commerce API integrations.

- Original authentication links now open public first-party routes
  `https://velshop.pages.dev/terms` and `/privacy` (also used from the buyer
  profile). Pages defaults align to the three actual canonical sites.
- The routes describe the observed prelaunch product behavior in Thai, English
  and Burmese. They explicitly distinguish test payments from real commercial
  operation, and describe account, messages, addresses, commerce and media
  processing through the existing Cloudflare/Neon/R2 stack. They omit the
  historical unverified email addresses. The pages are not represented as a
  completed legal policy or proof of compliance.
- Android existing settings text and registration dialog now truthfully
  describe network processing and let a prospective user read the prelaunch
  information before checking consent. Flutter exposes the equivalent
  information in its registration dialog. Existing account/consent checks
  remain unchanged. No new collector, provider, trust exception or data write.
- The company must approve full terms, privacy disclosures and applicable
  legal obligations before commercial opening; this patch is operational
  accuracy and working navigation, not legal advice.
