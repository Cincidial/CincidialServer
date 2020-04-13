# This script:
# 	Deletes the current files on the server
# 	Copies the files in this directory over (except for this script and readme)
# 	Sets the group and permissions of the directory to be accessible and fully usable by pm2

ssh cache@184.64.19.165 << EOF
rm -R /home/pm2/node_modules/cincidial_server || true
mkdir -p /home/pm2/node_modules/cincidial_server
EOF

scp ./package.json cache@184.64.19.165:/home/pm2/node_modules/cincidial_server
scp -r ./serverside cache@184.64.19.165:/home/pm2/node_modules/cincidial_server

ssh cache@184.64.19.165 << EOF
cd /home/pm2
chmod -R 770 node_modules || true
chown -R :pm2 node_modules || true
EOF