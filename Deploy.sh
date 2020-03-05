>/dev/null

ssh cache@184.64.19.165 << EOF
rm -R /home/pm2/websocketservice || true
mkdir /home/pm2/websocketservice
EOF

scp -r ./serverside cache@184.64.19.165:/home/pm2/websocketservice

ssh cache@184.64.19.165 << EOF
cd /home/pm2
chmod -R 770 websocketservice || true
chown -R :pm2 websocketservice || true
env HOME=/home/pm2 pm2 delete WebsocketServiceMain || true
env HOME=/home/pm2 pm2 start ./websocketservice/serverside/WebsocketServiceMain.js -f
env HOME=/home/pm2 pm2 save
EOF