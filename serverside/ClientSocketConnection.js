const maxSuccessivePings = 3; // Once max pings are made (with pongs) with no in between transmissions the socket should close
const timeoutDurationMs = 60_000;

var nextConnectionIndex = 0;
var connections = {};

exports.trackConnection = (socket) =>
{
	connections[nextConnectionIndex] = new ClientSocketConnection(socket, nextConnectionIndex);
	nextConnectionIndex++;
}

class ClientSocketConnection
{
	socket;
	connectionIndex;

	pingTimer;
	successivePingCount = 0; // Number of pings (with pongs) without anything in between

	constructor(socket, connectionIndex)
	{
		this.socket = socket;
		this.connectionIndex = connectionIndex;

		this.socket.on('end', this.onEndHandler);
		this.socket.on('data', this.onDataHandler);
		this.socket.on('timeout', this.onTimeoutHandler);
		this.socket.on('error', this.onErrorHandler);

		//socket.setTimeout(timeoutDurationMs);
	}

	end()
	{
		this.socket.end();
		connections[this.connectionIndex] = undefined;
	}

	onEndHandler()
	{

	}

	onDataHandler(data)
	{
		console.log(data);
	}

	onTimeoutHandler()
	{
		//socket.setTimeout(timeoutDurationMs);
	}

	onErrorHandler()
	{

	}
}
