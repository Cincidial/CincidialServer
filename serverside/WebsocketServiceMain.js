const Http = require('http');
const Crypto = require('crypto')

const originRegex = /^https:\/\/184.64.19.165/;
const webSocketGUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

const hostname = '127.0.0.1';
const externalRequestServerPort = 3230;
const internalRequestServerPort = 3228;

const externalRequestsServer = Http.createServer(externalConnectionHandler);
externalRequestsServer.listen(externalRequestServerPort, hostname);

const internalRequestsServer = Http.createServer(internalConnectionHandler);
internalRequestsServer.listen(internalRequestServerPort, hostname);

// If the same instance of an app opens ANOTHER websocket the previous server side one will be reused
var nextRequestId = 0;
var activeConnections = [];

function externalConnectionHandler(req, res)
{
	const validRequest = req.method !== null && req.method.match(/^GET/) !== null 
						 && req.httpVersionMajor >= 1 
						 && req.httpVersionMinor >= 1
						 && req.headers !== null
						 && req.headers.upgrade !== null && req.headers.upgrade.match(/^websocket/) !== null
						 && req.headers.connection !== null && req.headers.connection.match(/^Upgrade/) !== null
						 && req.headers['sec-websocket-version'] !== null
						 && req.headers['sec-websocket-key'] !== null
						 && req.headers.origin !== null;
	if (!validRequest)
	{
		res.statusCode = 400;
		res.write('Ensure: GET with at least http 1.1; proper origin; upgrade, connection, and sec-websocket headers');
		res.end();

		return;
	}

	const correctOrigin = req.headers.origin.match(originRegex) !== null;
	if (!correctOrigin)
	{
		res.statusCode = 403;
		res.end();

		return;
	}

	const socketVersionIsSupported = req.headers['sec-websocket-version'].match(/^13/) !== null;
	if (!socketVersionIsSupported)
	{
		res.statusCode = 400;
		res.setHeader('Sec-WebSocket-Version', '13');
		res.end();

		return;
	}

	res.statusCode = 101;
	res.setHeader('Connection', 'Upgrade');
	res.setHeader('Upgrade', 'websocket');
	res.setHeader('Sec-WebSocket-Version', '13');
	res.setHeader('Sec-WebSocket-Accept', deriveSecWebsocketAccept(req));
	res.end();
}

function internalConnectionHandler(req, res)
{

}

function deriveSecWebsocketAccept(req)
{
	const concatenatedKey = req.headers['sec-websocket-key'].trim() + webSocketGUID;
	return Crypto.createHash('sha1').update(concatenatedKey).digest('base64');
}