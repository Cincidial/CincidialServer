const Buffer = require('buffer').Buffer;

//////////////////////////////////////////////////////////////////
// Bit Masks for RFC-6455 header
//////////////////////////////////////////////////////////////////

// Byte 0
const BIT_MASK_FIN = 				0x80;
const BIT_MASK_ALL_RSV = 			0x70;
const BIT_MASK_OP_CODE = 			0x0F;

// Byte 1
const BIT_MASK_MASK = 				0x80;
const BIT_MASK_PAYLOAD_SMALL = 		0x7F;

// Byte 2
const BIT_MASK_PAYLOAD_LARGE_MSB = 	0x80;

//////////////////////////////////////////////////////////////////
// End Bit Masks for RFC-6455 header
//////////////////////////////////////////////////////////////////

//////////////////////////////////////////////////////////////////
// OP Codes for RFC-6455 header
//////////////////////////////////////////////////////////////////

const OP_CODE_CONTINUATION = 		0x0;
const OP_CODE_TEXT = 				0x1;
const OP_CODE_BINARY = 				0x2;
const OP_CODE_CLOSE = 				0x8;
const OP_CODE_PING = 				0x9;
const OP_CODE_PONG = 				0xA;

//////////////////////////////////////////////////////////////////
// End OP Codes for RFC-6455 header
//////////////////////////////////////////////////////////////////

//////////////////////////////////////////////////////////////////
// Specific Values for RFC-6455 header
//////////////////////////////////////////////////////////////////

const BUFFER_HEADER_SMALL_SIZE = 				6;
const BUFFER_HEADER_MEDIUM_SIZE = 				8;
const BUFFER_HEADER_LARGE_SIZE = 				14;
const BUFFER_HEADER_MEDIUM_INDICATOR_VALUE = 	126;
const BUFFER_HEADER_LARGE_INDICATOR_VALUE = 	127;

const BUFFER_SMALL_DATA_MASK_OFFSET = 			2;
const BUFFER_MEDIUM_DATA_MASK_OFFSET  = 		4;
const BUFFER_LARGE_DATA_MASK_OFFSET  = 			10;

//////////////////////////////////////////////////////////////////
// End Specific Values for RFC-6455 header
//////////////////////////////////////////////////////////////////

//////////////////////////////////////////////////////////////////
// Status Codes for RFC-6455 header
//////////////////////////////////////////////////////////////////

const CODE_NORMAL = 							1000;
const CODE_GOING_AWAY = 						1001;
const CODE_PROTOCOL_ERROR = 					1002;
const CODE_NOT_UNDERSTOOD_DATA_TYPE = 			1003;
const CODE_RESERVED = 							1004;
const CODE_RESERVED_NO_STATUS = 				1005;
const CODE_RESERVED_NO_STATUS_ABNORMAL = 		1006;
const CODE_INCONSISTENT_DATA = 					1007;
const CODE_GENERIC_POLICY_VIOLATION = 			1008;
const CODE_MESSAGE_TOO_BIG = 					1009;
const CODE_CLIENT_EXTENSION_TERMINATION = 		1010; // Not used by server
const CODE_UNEXPECTED_ERROR = 					1011;
const CODE_RESERVED_TLS_HANDSHAKE_ERROR = 		1015;

const CODE_BUF_NORMAL = 						Buffer.from('Normal closure');
const CODE_BUF_GOING_AWAY = 					Buffer.from('Endpoint disappearing');
const CODE_BUF_PROTOCOL_ERROR = 				Buffer.from('Protocol error');
const CODE_BUF_NOT_UNDERSTOOD_DATA_TYPE = 		Buffer.from('Unable to accept data type provided');
const CODE_BUF_INCONSISTENT_DATA = 				Buffer.from('Inconsistent data');
const CODE_BUF_GENERIC_POLICY_VIOLATION = 		Buffer.from('Policy violation');
const CODE_BUF_MESSAGE_TOO_BIG = 				Buffer.from('Message too big');
const CODE_BUF_UNEXPECTED_ERROR = 				Buffer.from('Unexpected error');

//////////////////////////////////////////////////////////////////
// End Status Codes for RFC-6455 header
//////////////////////////////////////////////////////////////////

//////////////////////////////////////////////////////////////////
// Maximums
//////////////////////////////////////////////////////////////////

const MAX_FRAMES = 				100;
const MAX_TOTAL_DATA_SIZE = 	1e6;

const MAX_SOCKET_DURATION_MS = 	60_000;

//////////////////////////////////////////////////////////////////
// End Maximums
//////////////////////////////////////////////////////////////////

//////////////////////////////////////////////////////////////////
// App Ports and Hostname
//////////////////////////////////////////////////////////////////

const APP_HOSTNAME = '127.0.0.1';

const PORT_YOUTUBE_DL = 3232;

//////////////////////////////////////////////////////////////////
// End App Ports and Hostname
//////////////////////////////////////////////////////////////////

var nextConnectionIndex = 0;
var connections = {};

exports.trackConnection = (clientSocket) =>
{
	connections[nextConnectionIndex] = new ClientSocketConnection(nextConnectionIndex, clientSocket);
	nextConnectionIndex++;
}

class ClientSocketConnection
{
	connectionIndex;

	clientSocket;
	appSocket = null;

	isClientInClosingState = false;
	isWaitingOnClientPong = false;
	serverToClientPingData = null;

	isClientMessageUsingText;
	clientMessageFrameCount;
	clientMessageWithHeadersTotalSize;
	clientMessageData;

	constructor(connectionIndex, clientSocket)
	{
		this.clientSocket = clientSocket;
		this.connectionIndex = connectionIndex;

		this.resetClientVariables.call(this);

		this.clientSocket.on('end', () => this.onClientEndHandler.call(this));
		this.clientSocket.on('data', (data) => this.onClientDataHandler.call(this, data));
		this.clientSocket.on('timeout', () => this.onClientTimeoutHandler.call(this));
		this.clientSocket.on('error', (e) => this.onClientErrorHandler.call(this, e));

		this.clientSocket.setTimeout(MAX_SOCKET_DURATION_MS);
	}

	resetClientVariables()
	{
		this.isClientMessageUsingText = false;
		this.clientMessageFrameCount = 0;
		this.clientMessageWithHeadersTotalSize = 0;
		this.clientMessageData = Buffer.allocUnsafe(0);
	}

	sendClientData(data)
	{
		if (this.isClientInClosingState) return;
	}

	sendClientPing()
	{
		if (this.isClientInClosingState) return;

		this.serverToClientPingData = Buffer.allocUnsafe(4);
		this.serverToClientPingData.writeFloatBE(Math.random() * 102_233.0);

		this.clientSocket.write(generateFrame(true, OP_CODE_PING, 4, this.serverToClientPingData));
	}

	sendClientPong(data)
	{
		if (this.isClientInClosingState) return;

		this.clientSocket.write(generateFrame(true, OP_CODE_PONG, data.length, data));
	}

	endClient(code, codeBuf, isReactionToCloseFrame)
	{
		console.log(`code: ${code} :: ${codeBuf.toString()}`);

		this.isClientInClosingState = true;

		var buf = Buffer.allocUnsafe(2); // 2 Is always length of code
		buf.writeUInt16BE(code);
		buf = Buffer.concat([buf, codeBuf], (2 + codeBuf.length));

		this.clientSocket.write(generateFrame(true, OP_CODE_CLOSE, buf.length, buf));

		// Inform app of close

		if (isReactionToCloseFrame)
		{
			this.closeClientSocket.call(this);
		}
	}

	closeClientSocket()
	{
		this.clientSocket.end();
		this.clientSocket.destroy();
		connections[this.connectionIndex] = undefined;

		// Inform app of close
	}

	sendAppData()
	{
		if (this.isClientInClosingState) return;

		if (this.appSocket == null)
		{
			if (!checkForPortMatch(port))
			{
				this.endClient(CODE_GENERIC_POLICY_VIOLATION, CODE_BUF_GENERIC_POLICY_VIOLATION, false);
				return;
			}

			this.appSocket = new Socket();
			this.appSocket.connect(port, APP_HOSTNAME, () => this.onAppConnectedHandler.call(this));
			this.appSocket.on('data', (data) => this.onAppDataHandler.call(this, data));
			this.appSocket.on('close', () => this.onAppCloseHandler.call(this));
			this.appSocket.on('error', (e) => this.onAppErrorHandler.call(this, e));
		}
	}

	onClientDataHandler(data)
	{
		if (data.length < BUFFER_HEADER_SMALL_SIZE)
		{
			this.endClient.call(this, CODE_PROTOCOL_ERROR, CODE_BUF_PROTOCOL_ERROR, false);
			return;
		}

		const opCode = data[0] & BIT_MASK_OP_CODE;
		if (opCode == OP_CODE_TEXT || opCode == OP_CODE_BINARY || opCode == OP_CODE_CONTINUATION)
		{
			this.clientMessageFrameCount++;
			this.clientMessageWithHeadersTotalSize += data.length;
		}

		if (this.clientMessageFrameCount >= MAX_FRAMES || this.clientMessageWithHeadersTotalSize >= MAX_TOTAL_DATA_SIZE)
		{
			console.log("Error: Max frames or data");
			this.endClient.call(this, CODE_GENERIC_POLICY_VIOLATION, CODE_BUF_GENERIC_POLICY_VIOLATION, false);
			return;
		}

		const hasRSV = (data[0] & BIT_MASK_ALL_RSV) !== 0;
		if (hasRSV)
		{
			console.log("Error: has RSV");
			this.endClient.call(this, CODE_PROTOCOL_ERROR, CODE_BUF_PROTOCOL_ERROR, false);
			return;
		}

		const hasMask = (data[1] & BIT_MASK_MASK) !== 0;
		if (!hasMask)
		{
			console.log("Error: does not have mask");
			this.endClient.call(this, CODE_PROTOCOL_ERROR, CODE_BUF_PROTOCOL_ERROR, false);
			return;
		}

		const payloadLengthSmall = data[1] & BIT_MASK_PAYLOAD_SMALL;
		var headerSize = BUFFER_HEADER_SMALL_SIZE;
		var acutalPayloadLength = payloadLengthSmall;
		var dataMaskByteOffset = BUFFER_SMALL_DATA_MASK_OFFSET;

		if (payloadLengthSmall == BUFFER_HEADER_MEDIUM_INDICATOR_VALUE)
		{
			if (data.length < BUFFER_HEADER_MEDIUM_SIZE)
			{
				console.log("Error: Claims medium buffer without proper size");
				this.endClient.call(this, CODE_PROTOCOL_ERROR, CODE_BUF_PROTOCOL_ERROR, false);
				return;
			}

			headerSize = BUFFER_HEADER_MEDIUM_SIZE;
			acutalPayloadLength = data.readUInt16BE(2);
			dataMaskByteOffset = BUFFER_MEDIUM_DATA_MASK_OFFSET;
		}
		else if (payloadLengthSmall == BUFFER_HEADER_LARGE_INDICATOR_VALUE)
		{
			if (data.length < BUFFER_HEADER_LARGE_SIZE)
			{
				console.log("Error: Claims large buffer without proper size");
				this.endClient.call(this, CODE_PROTOCOL_ERROR, CODE_BUF_PROTOCOL_ERROR, false);
				return;
			}

			const msbIsNotZero = (data[2] & BIT_MASK_PAYLOAD_LARGE_MSB) !== 0;
			if (msbIsNotZero)
			{
				console.log("Error: Large buffer MSB is no zero");
				this.endClient.call(this, CODE_PROTOCOL_ERROR, CODE_BUF_PROTOCOL_ERROR, false);
				return;
			}

			headerSize = BUFFER_HEADER_LARGE_SIZE;
			acutalPayloadLength = data.readBigUInt64BE(2);
			dataMaskByteOffset = BUFFER_LARGE_DATA_MASK_OFFSET;
		}

		const isLastFrame = (data[0] & BIT_MASK_FIN) !== 0;
		const applicationData = data.subarray(headerSize);

		const dataMaskKey = [];
		dataMaskKey[0] = data.readUInt8(dataMaskByteOffset);
		dataMaskKey[1] = data.readUInt8(dataMaskByteOffset + 1);
		dataMaskKey[2] = data.readUInt8(dataMaskByteOffset + 2);
		dataMaskKey[3] = data.readUInt8(dataMaskByteOffset + 3);

		if (opCode == OP_CODE_TEXT || opCode == OP_CODE_BINARY)
		{
			if (this.clientMessageFrameCount > 1)
			{
				console.log("Error: Text or Binary opcode found in non-first fragment");
				this.endClient.call(this, CODE_PROTOCOL_ERROR, CODE_BUF_PROTOCOL_ERROR, false);
				return;
			}

			this.isClientMessageUsingText = opCode == OP_CODE_TEXT;
		}
		else if (opCode == OP_CODE_CLOSE)
		{
			if (this.isClientInClosingState)
			{
				this.closeClientSocket.call(this);
			}

			if (applicationData.length > 0)
			{
				if (applicationData.length < 2)
				{
					console.log("Error: Claims error code in close frame, but no error code found");
					this.endClient.call(this, CODE_PROTOCOL_ERROR, CODE_BUF_PROTOCOL_ERROR, false);
					return;
				}

				const unmaskedData = unmaskData(applicationData, acutalPayloadLength, dataMaskKey);
				const code = unmaskedData.readUInt16BE(0);
				const codeBuf = unmaskedData.subarray(2);

				this.endClient.call(this, code, codeBuf, true);
				return;
			}

			this.endClient.call(this, CODE_NORMAL, CODE_BUF_NORMAL, true);
			return;
		}
		else if (opCode == OP_CODE_PING)
		{
			this.sendClientPong.call(this, unmaskData(applicationData, acutalPayloadLength, dataMaskKey));
			return;
		}
		else if (opCode == OP_CODE_PONG)
		{
			this.isWaitingOnClientPong = false;

			const unmaskedData = unmaskData(applicationData, acutalPayloadLength, dataMaskKey);
			if (serverToClientPingData.compare(unmaskedData) != 0)
			{
				console.log("Error: PONG data does not match data sent in PING");
				this.endClient.call(this, CODE_PROTOCOL_ERROR, CODE_BUF_PROTOCOL_ERROR, false);
				return;
			}

			return;
		}
		else if (opCode != OP_CODE_CONTINUATION)
		{
			console.log("Error: OpCode not recognized");
			this.endClient.call(this, CODE_PROTOCOL_ERROR, CODE_BUF_PROTOCOL_ERROR, false);
			return;
		}

		const unmaskedData = unmaskData(applicationData, acutalPayloadLength, dataMaskKey);
		const totalLength = this.clientMessageData.length + acutalPayloadLength;
		this.clientMessageData = Buffer.concat([this.clientMessageData, unmaskedData], totalLength);

		if (isLastFrame) 
		{
			if (this.isClientMessageUsingText && this.clientMessageData.toString('utf8').search(/\uFFFD/) !== -1)
			{
				console.log("Error: Text frames with non utf8 data");
				this.endClient.call(this, CODE_PROTOCOL_ERROR, CODE_BUF_PROTOCOL_ERROR, false);
				return;
			}

			this.sendAppData.call(this);
			this.resetClientVariables.call(this);
		}
	}

	onClientEndHandler()
	{
		// Inform app of close
	}

	onClientTimeoutHandler()
	{
		if (this.isClientInClosingState)
		{
			this.closeClientSocket.call(this);
			return;
		}

		this.clientSocket.setTimeout(MAX_SOCKET_DURATION_MS);

		if (this.isWaitingOnClientPong)
		{
			this.endClient.call(this, CODE_GOING_AWAY, CODE_BUF_GOING_AWAY, false);
		}
		else
		{
			this.isWaitingOnClientPong = true;
			this.sendClientPing.call(this);
		}
	}

	onClientErrorHandler(e)
	{
		console.error(`Client Error: ${e.name} :: ${e.message}`);
		console.error(e.stack);
	}

	onAppConnectedHandler()
	{

	}

	onAppDataHandler(data)
	{

	}

	onAppCloseHandler()
	{

	}

	onAppErrorHandler(e)
	{
		console.error(`App Error on port ${this.port}: ${e.name} :: ${e.message}`);
		console.error(e.stack);
	}
}

function unmaskData(data, dataLength, dataMaskKey)
{
	var unmaskedData = Buffer.allocUnsafe(dataLength);

	for (var i = 0; i < dataLength; i++)
	{
		unmaskedData[i] = data[i] ^ dataMaskKey[i % 4];
	}

	return unmaskedData;
}

function generateFrame(isLastFrame, opCode, payloadLength, payload)
{
	const header = Buffer.allocUnsafe(2);
	header.writeUInt8((opCode << 4) | (isLastFrame ? 0x01 : 0));

	if (payloadLength > 65_535)
	{
		const payloadLengthBuf = Buffer.allocUnsafe(8);
		payloadLengthBuf.writeBigUInt64BE(payloadLength);

		header.writeUInt8(254, 1);
		header = Buffer.concat([header, payloadLengthBuf], 10);
	}
	else if (payloadLength > 125)
	{
		const payloadLengthBuf = Buffer.allocUnsafe(2);
		payloadLengthBuf.writeUInt16BE(payloadLength);

		header.writeUInt8(252, 1);
		header = Buffer.concat([header, payloadLengthBuf], 4);
	}
	else
	{
		header.writeUInt8(payloadLength << 1, 1);
	}

	return Buffer.concat([header, payload]);
}

function checkForPortMatch(value)
{
	switch (value)
	{
		case PORT_YOUTUBE_DL:
			return true;

		default:
			return false;
	}
}