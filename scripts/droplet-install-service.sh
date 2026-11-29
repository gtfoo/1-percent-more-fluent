#!/usr/bin/env bash
# Install the systemd unit and the deploy-user sudoers entry. Root.
#
# Deliberately does not touch Caddy - that is a separate step, because a bad
# Caddy reload would take down the four sites already on this box.
#
# REFUSES TO RUN, since 2026-11-28.
#
# On 2026-11-28 the droplet agent moved this app's state out of the application
# directory - to /home/deploy/1-percent-more-fluent-data, with the unit's
# EnvironmentFile at <that>/env - as the first gate of phase 2. The live unit is
# theirs to maintain from here: INFRA.md says "Do not touch deploy layout", and
# this script writes the layout, as root.
#
# Re-running it would overwrite their unit. Before the template below was
# corrected it would also have pointed production at the directory they had just
# emptied, so the app would have started on a blank database and reported itself
# healthy. src/server/paths.ts cannot catch that one: under the in-place deploy an
# in-tree DATA_DIR is legitimately allowed, because it survived there for months.
#
# Kept rather than deleted, as the record of how the unit was first written. Ask
# the droplet agent for any change to it.
set -u
echo "refusing: fluent.service has been maintained by the droplet agent since 2026-11-28" >&2
echo "          (see the comment at the top of $0)" >&2
exit 1

IP="${DROPLET_IP:-167.71.196.128}"
OPTS="-o BatchMode=yes -o ConnectTimeout=10 -o StrictHostKeyChecking=accept-new"

ssh $OPTS -i ~/.ssh/carpark_deploy "root@$IP" 'bash -s' <<'REMOTE'
set -euo pipefail

echo "=== writing /etc/systemd/system/fluent.service ==="
cat > /etc/systemd/system/fluent.service <<'UNIT'
[Unit]
Description=1 Percent More Fluent
After=network.target

[Service]
Type=simple
User=deploy
WorkingDirectory=/home/deploy/1-percent-more-fluent
EnvironmentFile=/home/deploy/1-percent-more-fluent-data/env

# DATA_DIR must point OUTSIDE the application directory - not merely outside the
# build output. Corrected to the 2026-11-28 layout: under phase 2 the whole
# application directory is replaced by each release, so the old in-tree value,
# /home/deploy/1-percent-more-fluent/data, would be erased by rsync --delete.
Environment=DATA_DIR=/home/deploy/1-percent-more-fluent-data
Environment=NODE_ENV=production
Environment=PORT=3100
Environment=HOSTNAME=127.0.0.1

ExecStart=/usr/bin/node .next/standalone/server.js
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
UNIT

echo "=== sudoers so GitHub Actions can restart it ==="
# Validate into a temp file first; a malformed sudoers file breaks sudo entirely.
echo 'deploy ALL=(root) NOPASSWD: /usr/bin/systemctl restart fluent' > /tmp/fluent-sudoers
if visudo -c -f /tmp/fluent-sudoers; then
  install -m 440 /tmp/fluent-sudoers /etc/sudoers.d/fluent-deploy
  rm -f /tmp/fluent-sudoers
  echo "  installed"
else
  echo "  SUDOERS INVALID - not installed" >&2
  exit 1
fi
visudo -c >/dev/null && echo "  sudoers overall: OK"

echo "=== handing port 3100 from the temporary process to systemd ==="
pkill -f "standalone/server.j[s]" || true
sleep 2

systemctl daemon-reload
systemctl enable --now fluent
sleep 4

echo "=== state ==="
systemctl is-enabled fluent | sed 's|^|  enabled: |'
systemctl is-active fluent  | sed 's|^|  active: |'
curl -s -o /dev/null -m 10 -w "  app on 3100: %{http_code}\n" http://127.0.0.1:3100/ || echo "  app not answering"
systemctl status fluent --no-pager -n 6 | tail -8
REMOTE
