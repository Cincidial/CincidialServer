const newline = '\r\n';

/**
* Class to encapsulate a simple http response builder
*/
module.exports = class HttpResponseBuilder
{
	#statusCode;
	#statusCodeMeaning;
	#headers = [];
	#data = null;

	/**
	* Constructs a new HttpResponseBuilder
	*
	* @param statusCode - The http status code
	* @param statusCodeMeaning - The meaning of the http status code
	*/
	constructor(statusCode, statusCodeMeaning) 
	{
		this.#statusCode = statusCode;
		this.#statusCodeMeaning = statusCodeMeaning;
	}

	/**
	* Adds a header to the http response
	*
	* @param label - The label for the header, ex: 'Connection'
	* @param value - The value for the header, ex: 'Upgrade'
	*/
	addHeader = (label, value) =>
	{
		this.#headers.push({label: label, value: value});
	}

	/**
	* Set the data in the body of the http response
	*
	* @param data - The data in the body of the http response
	*/
	setData = (data) =>
	{
		this.#data = data;
	}

	/**
	* Creates a properly formatted http response string from the current configuration
	*/
	toHttpResponseString = () =>
	{
		var httpResponseString = `HTTP/1.1 ${this.#statusCode} ${this.#statusCodeMeaning}${newline}`;

		for (var i = 0; i < this.#headers.length; i++)
		{
			httpResponseString += `${this.#headers[i].label}: ${this.#headers[i].value}${newline}`;
		}

		if (this.#data != null)
		{
			httpResponseString += `Content-Type: text/plain${newline}`;
			httpResponseString += `Content-Length: ${this.#data.length}${newline}`;
		}

		httpResponseString += newline; // Only add 1 new line, because the last header will have added it's own
		
		if (this.#data != null)
		{
			httpResponseString += this.#data;
		}

		return httpResponseString;
	}
}