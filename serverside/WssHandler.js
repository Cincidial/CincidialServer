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

//////////////////////////////////////////////////////////////////
// End Maximums
//////////////////////////////////////////////////////////////////

var nextConnectionIndex = 0;
var connections = {};

var appOnDataCallback;
var appOnEndCallback;

/**
* Initializes the websocket connection handler
*
* @param onDataCallback - The callback to the app to make when a socket receives data. Ex: onData(data, sendCallback)
* @param onEndCallback - The callback to the app to make when a socket closes/timeouts. Ex: onEnd(id)
*/
exports.init = (onDataCallback, onEndCallback) =>
{
	appOnDataCallback = onDataCallback;
	appOnEndCallback = onEndCallback;
}

/**
* Tracks the connection provided
*
* @param socket - The socket for the connection to be tracked
*/
exports.trackConnection = (socket) =>
{
	connections[nextConnectionIndex] = new WssConnection(nextConnectionIndex, socket);
	nextConnectionIndex++;
}

/**
* Object representing a wss connection that is being tracked
*/
class WssConnection
{
	#connectionIndex;
	#socket;

	#isInClosingState;
	#isWaitingOnPong;
	#pingData;

	#isUsingText;
	#messageFrameCount;
	#messageWithHeadersTotalSize;
	#messageData;

	/**
	* Constructs a new WssConnection object
	*
	* @param connectionIndex - The index of this connection in the list of tracked connections
	* @param socket - The socket for the connection
	*/
	constructor(connectionIndex, socket)
	{
		this.#connectionIndex = connectionIndex;
		this.#socket = socket;

		this.#isInClosingState = false;
		this.#isWaitingOnPong = false;
		this.#pingData = null;

		this.#resetSocketVariables();
		this.#socket.on('data', this.#onDataHandler);
		this.#socket.on('end', this.#onEndHandler);
		this.#socket.on('error', this.#onErrorHandler);
		this.#socket.on('close', this.#onCloseHandler);
	}

	/**
	* Resets various variables used when receiving a series of frames comprising a message over the socket
	*/
	#resetSocketVariables = () =>
	{
		this.#isUsingText = false;
		this.#messageFrameCount = 0;
		this.#messageWithHeadersTotalSize = 0;
		this.#messageData = Buffer.allocUnsafe(0);
	}

	/**
	* Sends data over the socket as per RFC-6455. 
	* It is assumed to be text data.
	* This method is used as a callback when the app is handling received data, and wants to send something back
	*
	* @param data - The data to send
	*/
	#sendSocketData = (data) =>
	{
		if (this.#isInClosingState || this.#socket.destroyed) return;

		if (typeof data === 'string')
		{
			data = Buffer.from(data, 'utf8');
		}
		else if (typeof data === 'object')
		{
			data = Buffer.from(JSON.stringify(data), 'utf8');
		}

		const frame = generateFrame(true, OP_CODE_TEXT, data);
		if (!this.#socket.write(frame))
		{
			this.#socket.once('drain', frame);
		}
	}

	/**
	* Sends a ping as per RFC-6455.
	* Sends some random float as data, this data should be the same as received in a pong
	*/
	#sendPing = () =>
	{
		if (this.#isInClosingState || this.#socket.destroyed) return;

		this.#pingData = Buffer.allocUnsafe(4);
		this.#pingData.writeFloatBE(Math.random() * 102_233.0);

		this.#isWaitingOnPong = true;
		this.#socket.write(generateFrame(true, OP_CODE_PING, this.#pingData));
	}

	/**
	* Sends a pong as per RFC-6455
	*
	* @param data - The data to send in the pong
	*/
	#sendPong = (data) =>
	{
		if (this.#isInClosingState || this.#socket.destroyed) return;

		this.#socket.write(generateFrame(true, OP_CODE_PONG, data));
	}

	/**
	* Ends the socket connection
	*
	* @param code - The RFC-6455 compliant code for ending
	* @param codeBuf - Description of the code
	* @param isReactionToCloseFrame - Whether or not this end is a reaction to a close frame in wss
	*/
	#endSocket = (code, codeBuf, isReactionToCloseFrame) =>
	{
		this.#isInClosingState = true;

		if (!this.#socket.destroyed)
		{
			var buf = Buffer.allocUnsafe(2); // 2 Is always length of code
			buf.writeUInt16BE(code);
			buf = Buffer.concat([buf, codeBuf], (2 + codeBuf.length));

			this.#socket.write(generateFrame(true, OP_CODE_CLOSE, buf));
		}

		if (isReactionToCloseFrame)
		{
			this.#closeSocket();
		}
	}

	/**
	* Closes and destroys the socket
	*/
	#closeSocket = () =>
	{
		this.#socket.end();
		this.#socket.destroy();
		connections[this.#connectionIndex] = undefined;
	}

	/**
	* Handles the data received event
	*
	* @param data - The data received
	*/
	#onDataHandler = (data) =>
	{
		if (data.length < BUFFER_HEADER_SMALL_SIZE)
		{
			this.#endSocket(CODE_PROTOCOL_ERROR, CODE_BUF_PROTOCOL_ERROR, false);
			return;
		}

		const opCode = data[0] & BIT_MASK_OP_CODE;
		if (opCode == OP_CODE_TEXT || opCode == OP_CODE_BINARY || opCode == OP_CODE_CONTINUATION)
		{
			this.#messageFrameCount++;
			this.#messageWithHeadersTotalSize += data.length;
		}

		if (this.#messageFrameCount >= MAX_FRAMES || this.#messageWithHeadersTotalSize >= MAX_TOTAL_DATA_SIZE)
		{
			console.log("Error: Exceeded max frames or data");
			this.#endSocket(CODE_GENERIC_POLICY_VIOLATION, CODE_BUF_GENERIC_POLICY_VIOLATION, false);
			return;
		}

		const hasRSV = (data[0] & BIT_MASK_ALL_RSV) !== 0;
		if (hasRSV)
		{
			console.log("Error: has RSV");
			this.#endSocket(CODE_PROTOCOL_ERROR, CODE_BUF_PROTOCOL_ERROR, false);
			return;
		}

		const hasMask = (data[1] & BIT_MASK_MASK) !== 0;
		if (!hasMask)
		{
			console.log("Error: does not have mask");
			this.#endSocket(CODE_PROTOCOL_ERROR, CODE_BUF_PROTOCOL_ERROR, false);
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
				this.#endSocket(CODE_PROTOCOL_ERROR, CODE_BUF_PROTOCOL_ERROR, false);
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
				this.#endSocket(CODE_PROTOCOL_ERROR, CODE_BUF_PROTOCOL_ERROR, false);
				return;
			}

			const msbIsNotZero = (data[2] & BIT_MASK_PAYLOAD_LARGE_MSB) !== 0;
			if (msbIsNotZero)
			{
				console.log("Error: Large buffer MSB is not zero");
				this.#endSocket(CODE_PROTOCOL_ERROR, CODE_BUF_PROTOCOL_ERROR, false);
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
			if (this.#messageFrameCount > 1)
			{
				console.log("Error: Text or Binary opcode found in non-first fragment");
				this.#endSocket(CODE_PROTOCOL_ERROR, CODE_BUF_PROTOCOL_ERROR, false);
				return;
			}

			this.#isUsingText = opCode == OP_CODE_TEXT;
		}
		else if (opCode == OP_CODE_CLOSE)
		{
			if (this.#isInClosingState)
			{
				this.#closeSocket();
			}

			if (applicationData.length > 0)
			{
				if (applicationData.length < 2)
				{
					console.log("Error: Claims error code in close frame, but no error code found");
					this.#endSocket(CODE_PROTOCOL_ERROR, CODE_BUF_PROTOCOL_ERROR, false);
					return;
				}

				const unmaskedData = unmaskData(applicationData, acutalPayloadLength, dataMaskKey);
				const code = unmaskedData.readUInt16BE(0);
				const codeBuf = unmaskedData.subarray(2);

				this.#endSocket(code, codeBuf, true);
				return;
			}

			this.#endSocket(CODE_NORMAL, CODE_BUF_NORMAL, true);
			return;
		}
		else if (opCode == OP_CODE_PING)
		{
			this.#sendPong(unmaskData(applicationData, acutalPayloadLength, dataMaskKey));
			return;
		}
		else if (opCode == OP_CODE_PONG)
		{
			this.#isWaitingOnPong = false;

			const unmaskedData = unmaskData(applicationData, acutalPayloadLength, dataMaskKey);
			if (this.#pingData.compare(unmaskedData) != 0)
			{
				console.log("Error: PONG data does not match data sent in PING");
				this.#endSocket(CODE_PROTOCOL_ERROR, CODE_BUF_PROTOCOL_ERROR, false);
				return;
			}

			return;
		}
		else if (opCode != OP_CODE_CONTINUATION)
		{
			console.log("Error: OpCode not recognized");
			this.#endSocket(CODE_PROTOCOL_ERROR, CODE_BUF_PROTOCOL_ERROR, false);
			return;
		}

		const unmaskedData = unmaskData(applicationData, acutalPayloadLength, dataMaskKey);
		const totalLength = this.#messageData.length + acutalPayloadLength;
		this.#messageData = Buffer.concat([this.#messageData, unmaskedData], totalLength);

		if (isLastFrame) 
		{
			if (this.#isUsingText && this.#messageData.toString('utf8').search(/\uFFFD/) !== -1)
			{
				console.log("Error: Text frames with non utf8 data");
				this.#endSocket(CODE_PROTOCOL_ERROR, CODE_BUF_PROTOCOL_ERROR, false);
				return;
			}

			appOnDataCallback(this.#connectionIndex, this.#messageData, this.#sendSocketData);
			this.#resetSocketVariables();
		}
	}

	/**
	* Handles an end event on the socket connection
	*/
	#onEndHandler = () => { this.#closeSocket(); }

	/**
	* Handles an error event on the socket connection
	*
	* @param e - The error event
	*/
	#onErrorHandler = (e) =>
	{
		console.error(`Wss Error: ${e.name} :: ${e.message}`);
		console.error(e.stack);

		this.#closeSocket();
	}

	/**
	* Handles the on close event on the socket connection
	*
	* @param hadTransmissionError - True if there was a transmission error
	*/
	#onCloseHandler = (hadTransmissionError) =>
	{
		if (hadTransmissionError)
		{
			console.log(`Wss closed with transmission error`);
		}

		appOnEndCallback(this.#connectionIndex);
		connections[this.#connectionIndex] = undefined;
	}
}

/**
* Helper function to unmask the data from the websocket as per RFC-6455
*
* @param data - The data to unmask
* @param dataLength - The length of the data
* @param dataMaskKey - The key used to mask/unmask the data
* @return - The unmasked data
*/
function unmaskData(data, dataLength, dataMaskKey)
{
	var unmaskedData = Buffer.allocUnsafe(dataLength);

	for (var i = 0; i < dataLength; i++)
	{
		unmaskedData[i] = data[i] ^ dataMaskKey[i % 4];
	}

	return unmaskedData;
}

/**
* Helper function to generate a frame to send over the websocket as per RFC-6455
*
* @param isLastFrame - Whether or not this is the last frame in a sequence of frames
* @param opCode - The operation code for this frame
* @param payload - The actual payload to store in this frame
* @return - A buffer containing the frame as bytes
*/
function generateFrame(isLastFrame, opCode, payload)
{
	const payloadLength = payload.length;
	var header = Buffer.alloc(2);
	header.writeUInt8((isLastFrame ? 0x80 : 0x00) | opCode); // Fin bit to bit 7, bits 6-4 are 0, OpCode to bits 3-0

	if (payloadLength > 65_535)
	{
		const payloadLengthBuf = Buffer.alloc(8);
		payloadLengthBuf.writeBigUInt64BE(payloadLength);

		header.writeUInt8(BUFFER_HEADER_LARGE_INDICATOR_VALUE, 1);
		header = Buffer.concat([header, payloadLengthBuf], 10);
	}
	else if (payloadLength > 125)
	{
		const payloadLengthBuf = Buffer.alloc(2);
		payloadLengthBuf.writeUInt16BE(payloadLength);

		header.writeUInt8(BUFFER_HEADER_MEDIUM_INDICATOR_VALUE, 1);
		header = Buffer.concat([header, payloadLengthBuf], 4);
	}
	else
	{
		header.writeUInt8(payloadLength, 1);
	}

	return Buffer.concat([header, payload]);
}