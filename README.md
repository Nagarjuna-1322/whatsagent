# WhatsAgent

For the live hosted version, see [AWS preview setup](aws/README.md). Never upload a Windows working directory containing user data or linked-device profiles.

A local inbox for sorting messages by priority. The daily brief counts unfinished important messages across the retained history. Saved and Done are local labels. They do not mark messages read on WhatsApp.

## Start on Windows

1. Extract the ZIP to a private folder. Use Node.js 24 with npm and desktop Chrome or Edge. If the browser lives elsewhere, set PUPPETEER_EXECUTABLE_PATH to its executable.
2. Double-click Start.cmd. The first run installs locked packages from npm. Leave the terminal running and open http://127.0.0.1:3847 in a browser. If that address already shows WhatsAgent, use that instance.
3. Explore the sample inbox or create a local account. Demo changes reset on reload. No verification email is sent. There is no password recovery.
4. Use Add message for local classification without connecting WhatsApp. Use Test classifier to try rules without storing input. Contact rules use exact names or full numbers. Names alone can be imitated.
5. Optional live mode uses the unofficial [whatsapp-web.js client](https://github.com/pedroslopez/whatsapp-web.js). It can break when WhatsApp Web changes and account restrictions are possible. Select Link WhatsApp and Start connection. On your phone open Linked devices, choose Link a device and scan the private QR. Never share it.
6. After a server restart, sign in and start the connection again to resume a saved profile. If the connection fails, check your network and browser. Reset removes the local session. Confirm removal on your phone under Linked devices.

## Daily use

- Open the daily brief to review important messages. Search by name, text, phone, group or reason. Change a category to correct one item. Edit automation rules to change future results. Review classifications manually, especially for security or time-sensitive messages.
- Sync recent chats checks up to two recent messages per chat across up to 15 chats, skipping outgoing messages and duplicates. It does not run WhatsApp actions. Clearing the dashboard removes local history only. A later sync can import recent messages again.
- WhatsApp actions start disabled. Star, archive, mute and alerts apply to new live messages only. Muting lasts 30 days. Flagged suspicious messages skip all actions. Alerts contain a sender name instead of copying message contents. Group alerts require a single matching group with only yourself as a participant, named [WhatsAgent] Important, [WhatsAgent] Personal or [WhatsAgent] Advertising. A failed check skips delivery.
- Closing the dashboard or signing out leaves an active agent running until the server stops. Stop with Ctrl+C. Use your phone to revoke a linked device.

## Privacy and limits

Runs on loopback only. Classification uses rules and a small multilingual offline model. WhatsApp linking and sync need internet. No external AI service is used. This build is intended for a trusted personal PC. Do not expose it to a network. npm audit reported 12 high and 5 moderate findings in dependencies. The suggested forced downgrade was not applied. Recheck before sensitive use.

The newest 500 messages per account, including Saved and Done, are stored as plain text in data alongside local account records and a signing secret. Older items expire. Protect this folder and the Chromium profiles in %LOCALAPPDATA%\WhatsAgent. Do not share these, .wwebjs_cache or .wwebjs_auth. Local accounts share the same Windows user's file access. Keep a separate account for each phone.

## Development

Run npm ci --ignore-scripts, npm test and npm start from the project folder. The test suite uses synthetic messages and a simulated WhatsApp client. Real phone pairing and delivery require separate verification.
