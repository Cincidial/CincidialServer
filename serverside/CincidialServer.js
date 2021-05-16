const Crypto = require('crypto');
const FileSystem = require('fs');
const Http = require('http');
const Path = require('path');
const QueryString = require('querystring');

const WssHandler = require('./WssHandler.js');
const HttpResponseBuilder = require('./HttpResponseBuilder');

const hostname = '127.0.0.1';
const webSocketGUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

/**
* Class with the functionality to accept http connections and websocket connections
*/
module.exports = class CincidialServer
{
	#rootPathWithResources;
	#urlPathRoot;
	#defaultPagePath;

	#httpServer;
	#wssServer;

	#originRegex;
	#customHttpRequestHandlers;

	/**
	* Constructs a new CincidialServer, uses localhost
	*
	* @param rootPathWithResources - Path of the root directory with the css, html, javascript, and images folders (ex: ~/app)
	* @param urlPathRoot - The root in the url path. Ex: for www.app.com/test/function, 'test' is the root. Prefix this with a '/'
	* @param defaultPagePath - The path to the default page, relative to rootPathWithResources. prefix this with a slash. Ex: '/html/HomePage.html'
	*/
	constructor(rootPathWithResources, urlPathRoot, defaultPagePath)
	{
		this.#rootPathWithResources = rootPathWithResources;
		this.#urlPathRoot = urlPathRoot;
		this.#defaultPagePath = defaultPagePath;
		this.#customHttpRequestHandlers = {};
	}

	/**
	* Starts the http server
	*
	* @param httpPort - The port the http server will be listening on (localhost used)
	*/
	startHttpServer = (httpPort) =>
	{
		this.#httpServer = Http.createServer(this.#onHttpConnection);
		this.#httpServer.listen(httpPort, hostname);
	}

	/**
	* Starts the websocket server
	*
	* @param wssPort - The port the websocket server will be listening on (localhost used)
	* @param origin - The server origin. Ex: http://www.xyz ; www.xyz is the origin
	* @param onDataCallback - The callback to the app to make when a socket receives data. Ex: onData(id, data, sendBackCallback)
	* @param onEndCallback - The callback to the app to make when a socket closes/timeouts. Ex: onEnd(id)
	*/
	startWssServer = (wssPort, origin, onDataCallback, onEndCallback) =>
	{
		WssHandler.init(onDataCallback, onEndCallback);
		this.#originRegex = new RegExp(`^https://${origin}`);

		this.#wssServer = Http.createServer(this.#onWssConnection);
		this.#wssServer.on('upgrade', this.#wssConnectionUpgradeHandler);
		this.#wssServer.listen(wssPort, hostname);
	}

	/**
	* Adds a custom http get handler that can be called when:
	*	- An http get is received
	*	- The request part of the url, that is the part following the baseUrl (ex: in <>, www.xyz/root</REQUEST>) matches the value provided
	*	- If the request part matches, but there is still more following that, the handler is only invoked if what follows is query
	*		- Ex: www.xyz/root</REQUEST>?...
	*
	* @param pathAfterRoot - The request url path, ex: in <>, www.xyz/root</REQUEST>. Must include the first '/'
	* @param handlerCallback - The callback to invoke when the request is made. handlerCallback(queryAsJson, res)
	*/
	addHttpGetHandler = (pathAfterRoot, handlerCallback) =>
	{
		this.#customHttpRequestHandlers[pathAfterRoot] = handlerCallback;
	}

	/**
	* Sends a file in response to an http request
	*
	* @param res - The response this will be sent over
	* @param path - The path to the file
	* @param mimetype - The mime type to use
	*/
	sendHttpFileResponse = (res, path, mimetype) =>
	{
		FileSystem.readFile(path, function(error, fileResponse)
		{
			if(error)
			{
				res.writeHead(404);
				console.log("Error reading file in file response:\n" + error);
			}
			else
			{
				res.stausCode = 200;
				res.setHeader('Content-Type', mimetype);
				res.write(fileResponse);
			}

			res.end();
		});
	}

	/**
	* Handler for when the http server receives a connection
	*
	* @param req - The request for this connection
	* @param res - The response for this connection
	*/
	#onHttpConnection = (req, res) => 
	{
		// Only handle GET requests
		if (req.method == null || req.method.match(/^GET/) == null)
		{
			res.writeHead(405).end(); // Method not allowed code
			console.log('Only GET requests are supported');
			return;
		}

		const urlWithoutBase = req.url.substring(this.#urlPathRoot.length);
		const indexOfQueryStart = urlWithoutBase.indexOf('?');
		const requestAction = indexOfQueryStart === -1 ? urlWithoutBase : urlWithoutBase.substring(0, indexOfQueryStart);

		if (requestAction.length == 0)
		{
			this.sendHttpFileResponse(res, this.#rootPathWithResources + this.#defaultPagePath, 'text/html');
			return;
		}
		else if (this.#customHttpRequestHandlers[requestAction] != undefined)
		{
			const queryAsJson = indexOfQueryStart === -1 
				? {} 
				: QueryString.parse(urlWithoutBase.substring(indexOfQueryStart + 1));

			this.#customHttpRequestHandlers[requestAction](queryAsJson, res);
			return;
		}

		const fileRequestPath = `${this.#rootPathWithResources}${Path.sep}` + requestAction;
		const fileExtension = Path.extname(requestAction);

		var mimeType;

		// Once there gets to be more of these use a dictionary
		if (fileExtension === '.html') mimeType = 'text/html';
		else if (fileExtension === '.css') mimeType = 'text/css';
		else if (fileExtension === '.js') mimeType = 'application/javascript';
		else if (fileExtension === '.png') mimeType = 'image/png';
		else if (fileExtension === '.wav') mimeType = 'audio/wav';
		else if (fileExtension === '.mp3') mimeType = 'audio/mpeg';
		else
		{
			res.writeHead(404).end();
			console.log("Error, file request missing file ext");
			return;
		}

		this.sendHttpFileResponse(res, fileRequestPath, mimeType);
	}

	/**
	* Handler for when the http server recieves a connection
	*
	* @param req - The request for this connection
	* @param res - The response for this connection
	*/
	#onWssConnection = (req, res) => { res.writeHead(403).end(); }

	/**
	* Handler for when the wss server receives a connectino upgrade request
	*
	* @param req - The request for this connection
	* @param socket - The socket for this connection
	*/
	#wssConnectionUpgradeHandler = (req, socket) =>
	{
		const validRequest = req.method !== null && req.method.match(/^GET/) !== null 
							 && req.httpVersionMajor >= 1 
							 && req.httpVersionMinor >= 1
							 && req.headers !== null
							 && req.headers.upgrade !== null && req.headers.upgrade.match(/^websocket/) !== null
							 && req.headers.connection !== null && req.headers.connection.match(/^upgrade/) !== null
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

		const correctOrigin = req.headers.origin.match(this.#originRegex) !== null;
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

		const reqWebSocketKey = req.headers['sec-websocket-key'].trim() + webSocketGUID;
		const webSocketAcceptKey = Crypto.createHash('sha1').update(reqWebSocketKey).digest('base64');

		const responseBuilder = new HttpResponseBuilder(101, Http.STATUS_CODES[101]);
		responseBuilder.addHeader('Connection', 'Upgrade');
		responseBuilder.addHeader('Upgrade', 'websocket');
		responseBuilder.addHeader('Sec-WebSocket-Version', '13');
		responseBuilder.addHeader('Sec-WebSocket-Accept', webSocketAcceptKey);

		WssHandler.trackConnection(socket);
		socket.write(responseBuilder.toHttpResponseString());
	}
}