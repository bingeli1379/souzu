# @souzu/rest-client

The fetch that a souzu source plugin talking to a REST API needs, as GitHub's and GitLab's do: a base URL and headers you pass in, a 30-second timeout so a request that never answers does not hold the poll round, a JSON body (a page that is not JSON, such as a proxy's 502 in HTML, is kept as text so the status still tells what failed), and the next page read from the `Link` header. `pages` walks those next links for a GET. Both APIs differ only in the address and the headers, so they share this one client; what each plugin does with an error answer stays in the plugin.
