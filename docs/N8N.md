# Using it with n8n

This was tested with a stand-in that checks the signature, not yet with a real n8n.

Both directions use the same signature. For the text `{X-Timestamp}.{body}`:

```
X-Signature: sha256=<HMAC SHA-256 of that text with the secret, in hex>
```

`X-Delivery-Id` is different for every message and stays the same when one is sent again.

## A workflow here starts one in n8n

1. In n8n, add a **Webhook** node: method POST, and turn on **Raw Body** in its options.
2. Copy its production address. Here, open **Settings**, **n8n**, **Add a connection** and paste it.
3. Copy the secret that is shown once.
4. In your workflow, add the step **Send to n8n** and choose the connection.

To check the sender in n8n, use a **Crypto** node (HMAC, SHA256, the secret, HEX) on the timestamp, a dot and the raw body. Compare the result with the header in an **If** node.

n8n should answer within 20 seconds. If its workflow takes longer, let the Webhook node respond immediately.

## n8n starts a workflow here

1. Open the workflow, then **Webhook**, and press **Make a webhook**. Copy the address and the secret.
2. In n8n, build the body as text in an **Edit Fields** node, with the names of your Start step.
3. Add a **Crypto** node: HMAC, SHA256, HEX, the secret, and as value the time in seconds, a dot and exactly that text.
4. Add an **HTTP Request** node: POST, the address, the body as raw JSON text, and the three headers.

The answer has the id of the run. 202 means started, 200 means that this delivery id was already here.

| Answer | Meaning |
|---|---|
| 401 `bad_signature` | Wrong secret, or the body was changed after signing |
| 401 `too_old` | The time is more than five minutes off |
| 422 `bad_input` | A field of the Start step is missing or has the wrong type |
| 429 | Too many messages or runs at once. Try again later |
