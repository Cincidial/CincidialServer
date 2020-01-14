const maxSuccessivePings = 3; // Once max pings are made (with returning pongs) with no in between transmissions the socket should close

module.exports = class ClientSocketConnection
{
	connectionId;

	pingTimer;
	successivePingCount = 0; // Number of pings without anything in between
}