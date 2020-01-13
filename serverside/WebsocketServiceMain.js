const Http = require('http');

const hostname = '127.0.0.1';
const port = 3230;
const server = Http.createServer(connectionHandler);
server.listen(port, hostname);

// If the same instance of an app opens ANOTHER websocket the previous server side one will be reused
var nextRequestId = 0;
var activeConnections = [];

function connectionHandler(req, res)
{
	console.log(req.headers);
}