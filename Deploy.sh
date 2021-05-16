# This script:
# 	Deletes the current files on the server
# 	Copies the files in this directory over (except for this script and readme)
# 	Sets the group and permissions of the directory to be accessible and fully usable by pm2

ssh cache@cincidialstudios.com << EOF
rm -R /home/pm2/node_modules/cincidial_server || true
mkdir -p /home/pm2/node_modules/cincidial_server
EOF

scp ./package.json cache@cincidialstudios.com:/home/pm2/node_modules/cincidial_server
scp -r ./serverside cache@cincidialstudios.com:/home/pm2/node_modules/cincidial_server

ssh cache@cincidialstudios.com << EOF
cd /home/pm2
chmod -R 770 node_modules || true
chown -R :pm2 node_modules || true
EOF