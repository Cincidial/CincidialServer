const Http = require('http');
const Crypto = require('crypto');

const HttpResponseBuilder = require('./HttpResponseBuilder');
const ClientSocketConnection = require('./ClientSocketConnection.js');

const originRegex = /^https:\/\/184.64.19.165/;
const appPortRegex = /\?p=(\d{4})$/;
const webSocketGUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

//////////////////////////////////////////////////////////////////
// App Ports and Hostname
//////////////////////////////////////////////////////////////////

const APP_HOSTNAME = '127.0.0.1';

const websocketServerPort = 3230;
const PORT_YOUTUBE_DL = 3232;

//////////////////////////////////////////////////////////////////
// End App Ports and Hostname
//////////////////////////////////////////////////////////////////

const server = Http.createServer(connectionHandler);
server.keepAliveTimeout = 0;
server.listen(websocketServerPort, APP_HOSTNAME);
server.on('upgrade', connectionUpgradeHandler);

function connectionHandler(req, res)
{
	res.statusCode = 403; 
	res.end();
}

function connectionUpgradeHandler(req, socket)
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

		socket.end(responseBuilder.toHttpResponseString());
		return;
	}

	const regexResult = req.url.match(appPortRegex);
	const hasValidAppPort = regexResult.length == 2 && checkForAppPortMatch(parseInt(regexResult[1]));
	if (!hasValidAppPort)
	{
		const responseBuilder = new HttpResponseBuilder(403, Http.STATUS_CODES[403]);

		socket.end(responseBuilder.toHttpResponseString());
		return;
	}

	const correctOrigin = req.headers.origin.match(originRegex) !== null;
	if (!correctOrigin)
	{
		const responseBuilder = new HttpResponseBuilder(403, Http.STATUS_CODES[403]);

		socket.end(responseBuilder.toHttpResponseString());
		return;
	}

	const socketVersionIsSupported = req.headers['sec-websocket-version'].match(/^13/) !== null;
	if (!socketVersionIsSupported)
	{
		const responseBuilder = new HttpResponseBuilder(400, Http.STATUS_CODES[400]);
		responseBuilder.addHeader('Sec-WebSocket-Version', '13');
		
		socket.end(responseBuilder.toHttpResponseString());
		return;
	}

	const responseBuilder = new HttpResponseBuilder(101, Http.STATUS_CODES[101]);
	responseBuilder.addHeader('Connection', 'Upgrade');
	responseBuilder.addHeader('Upgrade', 'websocket');
	responseBuilder.addHeader('Sec-WebSocket-Version', '13');
	responseBuilder.addHeader('Sec-WebSocket-Accept', deriveSecWebsocketAccept(req));
	const httpResponse = responseBuilder.toHttpResponseString();

	ClientSocketConnection.trackConnection(socket, parseInt(regexResult[1]), httpResponse);
}

function deriveSecWebsocketAccept(req)
{
	const concatenatedKey = req.headers['sec-websocket-key'].trim() + webSocketGUID;
	return Crypto.createHash('sha1').update(concatenatedKey).digest('base64');
}

function checkForAppPortMatch(port)
{
	switch (port)
	{
		case PORT_YOUTUBE_DL:
			return true;

		default:
			return false;
	}
}