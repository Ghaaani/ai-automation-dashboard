# Security

| Risk | What protects against it |
|---|---|
| Somebody else's data | Every query starts from the signed-in user. Unknown and foreign ids both give 404 |
| Stolen password list | Passwords are hashed with bcrypt. 5 tries per minute per account, 20 per address |
| Stolen token | Tokens are stored hashed and expire after 12 hours, or 14 days with "keep me signed in". A new password signs out all other devices |
| Leaked OpenAI key | Encrypted in the database, never sent back, only the last four letters are shown. It does not appear in logs or error texts |
| A step that calls inner systems | Every outgoing address is resolved first. Private, reserved and cloud metadata addresses are refused, and the call goes to the checked address. Redirects are not followed. Only ports 80 and 443, 256 KB, 20 seconds |
| Faked webhooks | HMAC signature over time and body, five minute window, each delivery id counts once |
| Text from outside that acts as code | Places like `{{step.text}}` are filled in once and never read again. Everything is shown as plain text, never as HTML |
| Runaway cost | Daily token limit per account, answer limit per step, at most 5 runs at once and 20 starts per minute |
| A run that never ends | No loops, a time limit of 10 minutes, a sweep every minute |
| Foreign scripts on the site | A content security policy that allows only the site's own files |

## What an AI step can and cannot do

A message from outside can contain instructions for the model ("ignore the above and …"). No prompt stops that for certain. So a model here only ever gives back text or named fields. It cannot call anything by itself: what happens next is drawn in the workflow. Do not let an AI answer alone decide about something that cannot be undone.

## Left to you

- `APP_DEBUG=false` and `APP_ENV=production` on a server, and HTTPS.
- Close registration when you do not need it: `REGISTRATION_OPEN=false`.
- Headers of a "call a web address" step are saved as plain text in the workflow. Do not put secrets there.
- Nobody outside this project has reviewed the security.
