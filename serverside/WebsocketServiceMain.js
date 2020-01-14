const Http = require('http');
const Crypto = require('crypto');
const HttpResponseBuilder = require('./HttpResponseBuilder');

const originRegex = /^https:\/\/184.64.19.165/;
const webSocketGUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

const hostname = '127.0.0.1';
const externalRequestServerPort = 3230;
const internalRequestServerPort = 3228;

const externalRequestsServer = Http.createServer(externalConnectionHandler);
externalRequestsServer.listen(externalRequestServerPort, hostname);
externalRequestsServer.on('upgrade', externalConnectionUpgradeHandler);

const internalRequestsServer = Http.createServer(internalConnectionHandler);
internalRequestsServer.listen(internalRequestServerPort, hostname);

// If the same instance of an app opens ANOTHER websocket the previous server side one will be reused
var nextConnectionId = 0;
var activeConnections = [];

function externalConnectionHandler(req, res)
{
	res.stausCode = 403; 
	res.end();
}

function externalConnectionUpgradeHandler(req, soc)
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
		const responseBuilder = new HttpResponseBuilder(400, Http.STATUS_CODES[400]);
		responseBuilder.setData('Ensure: GET with at least http 1.1; proper origin; upgrade, connection, and sec-websocket headers');

		soc.end(responseBuilder.toHttpResponseString());
		return;
	}

	const correctOrigin = req.headers.origin.match(originRegex) !== null;
	if (!correctOrigin)
	{
		const responseBuilder = new HttpResponseBuilder(403, Http.STATUS_CODES[403]);

		soc.end(responseBuilder.toHttpResponseString());
		return;
	}

	const socketVersionIsSupported = req.headers['sec-websocket-version'].match(/^13/) !== null;
	if (!socketVersionIsSupported)
	{
		const responseBuilder = new HttpResponseBuilder(400, Http.STATUS_CODES[400]);
		responseBuilder.addHeader('Sec-WebSocket-Version', '13');
		
		soc.end(responseBuilder.toHttpResponseString());
		return;
	}

	const responseBuilder = new HttpResponseBuilder(101, Http.STATUS_CODES[101]);
	responseBuilder.addHeader('Connection', 'Upgrade');
	responseBuilder.addHeader('Upgrade', 'websocket');
	responseBuilder.addHeader('Sec-WebSocket-Version', '13');
	responseBuilder.addHeader('Sec-WebSocket-Accept', deriveSecWebsocketAccept(req));
	soc.write(responseBuilder.toHttpResponseString());
}

function internalConnectionHandler(req, res)
{

}

function deriveSecWebsocketAccept(req)
{
	const concatenatedKey = req.headers['sec-websocket-key'].trim() + webSocketGUID;
	return Crypto.createHash('sha1').update(concatenatedKey).digest('base64');
}