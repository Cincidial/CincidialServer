const newline = '\r\n';

module.exports = class HttpResponseBuilder
{
	statusCode;
	statusCodeMeaning;
	headers = [];
	data = null;

	constructor(statusCode, statusCodeMeaning) 
	{
		this.statusCode = statusCode;
		this.statusCodeMeaning = statusCodeMeaning;
	}

	addHeader(label, value)
	{
		this.headers.push({label: label, value: value});
	}

	setData(value)
	{
		this.data = value;
	}

	toHttpResponseString()
	{
		var httpResponseString = `HTTP/1.1 ${this.statusCode} ${this.statusCodeMeaning}${newline}`;

		for (var i = 0; i < this.headers.length; i++)
		{
			httpResponseString += `${this.headers[i].label}: ${this.headers[i].value}${newline}`;
		}

		httpResponseString += newline + newline;
		httpResponseString += this.data;

		return httpResponseString;
	}
}