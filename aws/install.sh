#!/bin/bash
# Run on a fresh Debian 13 host from the reviewed checkout.
set -euo pipefail
cd "$(dirname "$0")/.."
ip=$1
frontend=$2
[[ $EUID == 0 && $ip =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}$ && $frontend =~ ^https://[a-z0-9.-]+$ ]] || exit 2
export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get install -y cron chromium xvfb xauth nginx nodejs npm python3-venv ca-certificates
python3 -m venv /opt/certbot
/opt/certbot/bin/pip install 'certbot>=5.4,<7'
id whatsagent >/dev/null 2>&1 || useradd --system --home-dir /var/lib/whatsagent --shell /usr/sbin/nologin whatsagent
install -d -o whatsagent -g whatsagent -m 700 /var/lib/whatsagent
install -d /opt/whatsagent
cp -r src public package.json package-lock.json /opt/whatsagent/
install -D aws/owner.js /opt/whatsagent/aws/owner.js
cd /opt/whatsagent
npm install --prefix /opt/whatsagent-runtime --ignore-scripts --no-audit --no-fund node-linux-x64@24
PATH=/opt/whatsagent-runtime/node_modules/node-linux-x64/bin:$PATH npm ci --ignore-scripts --omit=dev
cat >/etc/whatsagent.env <<EOF
WA_BACKEND_ORIGIN=https://$ip
WA_FRONTEND_ORIGIN=$frontend
WA_DATA_DIR=/var/lib/whatsagent
WA_VIRTUAL_DISPLAY=1
PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium
EOF
cat >/etc/systemd/system/whatsagent.service <<'EOF'
[Unit]
Description=WhatsAgent
After=network-online.target
Wants=network-online.target
[Service]
User=whatsagent
WorkingDirectory=/var/lib/whatsagent
EnvironmentFile=/etc/whatsagent.env
ExecStart=/usr/bin/xvfb-run -a /opt/whatsagent-runtime/node_modules/node-linux-x64/bin/node /opt/whatsagent/src/index.js
UMask=0077
Restart=always
RestartSec=5
KillMode=control-group
TimeoutStopSec=45
PrivateTmp=true
ProtectSystem=strict
ReadWritePaths=/var/lib/whatsagent
ProtectHome=true
[Install]
WantedBy=multi-user.target
EOF
mkdir -p /var/www/acme
cat >/etc/nginx/sites-available/default <<'EOF'
limit_req_zone $binary_remote_addr zone=signin:10m rate=6r/m;
map $http_upgrade $wa_connection { default upgrade; '' close; }
server {
  listen 80 default_server;
  location /.well-known/acme-challenge/ { root /var/www/acme; }
  location / { return 404; }
}
EOF
nginx -t
systemctl enable --now nginx
systemctl reload nginx
/opt/certbot/bin/certbot certonly --agree-tos -n --register-unsafely-without-email --preferred-profile shortlived \
  --webroot -w /var/www/acme --ip-address "$ip" --cert-name whatsagent --keep-until-expiring
cat >>/etc/nginx/sites-available/default <<'EOF'
server {
  listen 443 ssl;
  ssl_certificate /etc/letsencrypt/live/whatsagent/fullchain.pem;
  ssl_certificate_key /etc/letsencrypt/live/whatsagent/privkey.pem;
  access_log off;
  client_max_body_size 128k;
  proxy_http_version 1.1;
  proxy_set_header Host $http_host;
  proxy_set_header X-Forwarded-Proto https;
  proxy_set_header Upgrade $http_upgrade;
  proxy_set_header Connection $wa_connection;
  proxy_read_timeout 90s;
  location ~* ^/api/auth/(login|google)/?$ {
    limit_req zone=signin burst=5 nodelay;
    limit_req_status 429;
    proxy_pass http://127.0.0.1:3847;
  }
  location / { proxy_pass http://127.0.0.1:3847; }
}
EOF
nginx -t
systemctl reload nginx
cat >/etc/cron.d/whatsagent-tls <<'EOF'
17 */6 * * * root /opt/certbot/bin/certbot renew -q --deploy-hook "systemctl reload nginx"
EOF
systemctl enable --now cron
systemctl daemon-reload
systemctl enable whatsagent
systemctl restart whatsagent
echo "Backend https://$ip ready for checks. Create the owner over SSH as described in aws/README.md."
