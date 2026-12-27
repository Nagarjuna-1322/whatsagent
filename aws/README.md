# Live WhatsAgent on AWS

Amplify Gen 3 hosts the browser files. Its hosting service does not accept WebSocket upgrades. A single Debian EC2 instance runs Node, Chromium on a private virtual display, Nginx and the real WhatsApp Web connector. Do not run multiple writers on the same account files or browser profile.

## Preview only

1. Check your AWS project, Sydney Region and available credits. The instance, encrypted disk, public IPv4 address and network use can cost money. Use a public subnet with an internet gateway, an SSH key you control and a Debian 13 amd64 AMI from [Debian](https://wiki.debian.org/Cloud/AmazonEC2Image/Trixie) (owner 136693071363, root /dev/xvda). Create a CloudFormation stack from host.yaml. Supply your current single public IPv4 for SSH. Verify its SSH fingerprint against the EC2 console boot log.
2. From the repository root, build the five public assets with the stack's PublicIP. The frontend build needs Node 24 and no npm install. With PowerShell and your own allocated IP replacing the placeholder, run

~~~powershell
$env:WA_FRONTEND_ORIGIN = 'https://<stable-preview-host>' # omit only before the first preview URL exists
$env:WA_BACKEND_ORIGIN = 'https://<PublicIP>'
npm run build
aws amplifygen3 deploy --profile whatsagent --region ap-southeast-2 --app whatsagent --env preview --prebuilt dist
aws amplifygen3 env get --profile whatsagent --region ap-southeast-2 --app whatsagent --env preview
~~~

3. On a fresh Debian 13 server, as admin, transfer a reviewed checkout or only src, public, package.json, package-lock.json and aws. Never copy data, browser profiles, .env or node_modules. From that directory, run the following using the **stable preview environment URL** without a trailing slash. The built client redirects version-specific URLs to WA_FRONTEND_ORIGIN. For a previously published client without that redirect, add its exact HTTPS origin as WA_DEPLOYMENT_ORIGIN in /etc/whatsagent.env and restart whatsagent. Remove it when the old link is retired.

~~~sh
sudo bash aws/install.sh <PublicIP> https://<preview-host>
sudo -u whatsagent env WA_DATA_DIR=/var/lib/whatsagent node /opt/whatsagent/aws/owner.js <owner-email>
~~~

The installer replaces the default Nginx site and uses port 80 for certificate validation. It obtains a [short-lived IP certificate](https://letsencrypt.org/2026/03/11/shorter-certs-certbot) and checks renewal every six hours. Check renewal with sudo /opt/certbot/bin/certbot renew --dry-run. Monitor expiry independently. Store the generated password privately. There is no public registration or password recovery. Sign in through the stable preview URL. Browsers blocking partitioned cookies can sign in directly at the backend HTTPS address.

4. Select Link WhatsApp, then Start connection. Scan the QR privately from Linked devices on the phone. The connector is unofficial and can break or lead to restrictions. No WhatsApp session is imported. Test with a non-sensitive account first. Message bodies (up to 500), rules, session keys and linked profiles are private files in /var/lib/whatsagent, readable by the service and root. Signing out does not stop the worker. Unlink on the phone before retirement.

## Operations

- Run npm test after npm ci with PUPPETEER_SKIP_DOWNLOAD=true on your development machine. On EC2 inspect sudo systemctl status whatsagent nginx and sudo journalctl -u whatsagent. Back up encrypted storage before updates. Keep Chromium and Debian patched. Restart with sudo systemctl restart whatsagent. The worker reopens previously linked profiles. A revoked or stale session requires linking again.
- A direct upload avoids GIT_CLONE_FAILED. Native builds need WA_BACKEND_ORIGIN set in the corresponding Amplify environment and access to the GitHub repository. Do not publish credentials as frontend variables. Never trust a wildcard preview origin. Production shares the same private owner inbox when configured on this worker. Pushing main can publish immediately.
- Before releasing the IP, remove the frontend pointing to it. Otherwise the address may be reused. Terminate the preview stack when finished. Its root volume survives termination to protect messages and continues to incur storage charges. Review and delete it separately after backup. Remove temporary management resources and the dedicated SSH key when no longer needed.

## Production Google login

On the worker set WA_PRODUCTION_ORIGIN to the exact HTTPS site origin and WA_GOOGLE_CLIENT_ID to a Google Web OAuth client ID in /etc/whatsagent.env. Restart whatsagent. Configure the same ID and the production WA_FRONTEND_ORIGIN and WA_BACKEND_ORIGIN at build time. Register the stable production site under Authorized JavaScript origins in Google Auth Platform. No Google secret belongs in this build.

Google Identity Services returns a signed ID token. The worker checks it with Google's library and opens a separate inbox for each verified Google subject. No password is required for Google sign-in. Existing password accounts are never assigned to Google users. Password login remains available. The preview and production environments share the existing WhatsApp worker and data. Keep both frontend deployments under trusted control and do not delete the original EC2 stack while production uses it.
