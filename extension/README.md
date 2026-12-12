# Prompt Compiler browser extension

This Manifest V3 extension adds a prompt editing action to ChatGPT, Claude and Gemini. It sends the draft to the configured Prompt Compiler backend for compilation. A chat website login does not grant the extension model access.

1. Use a trusted Prompt Compiler server. For local development, start the [normal development API](../README.md#running-the-app) on port 8080.
2. In a Chromium browser, open `chrome://extensions`, turn on developer mode and choose **Load unpacked**. Select this `extension` directory.
3. Open the extension popup and enter the backend URL. Use `http://127.0.0.1:8080` on the same computer or HTTPS on a remote server. Leave the optional backend key blank for the default setup. Choose **Save Config**.
4. Reload a supported chat page and try a short draft without private data. Check the result before sending it to the chat.

Settings and preview history use local browser storage. The optional key field is reserved for deployments that require their own Prompt Compiler access key. Never enter a provider API key or ChatGPT credential there. The extension uses the server’s default compile mode, which can consume the server’s model budget. The personal studio bridge accepts only its own web interface.

Run `node --test extension/*.test.mjs` from the repository root to check the extension helpers.
