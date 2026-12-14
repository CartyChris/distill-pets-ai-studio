# Synthetic course providers

Select the provider and model in Studio. Each generation request sends the prompt shown in the request preview to the chosen destination. A cloud provider receives the prompt and can process generated text under its terms. Keep confidential material out of prompts unless you have permission to send it to that provider.

## OpenAI

Add a project API key in Transfer Lab. Refresh the catalog to list the IDs returned for that key, or enter a model ID directly. The API catalog includes specialized models such as embeddings, audio, and moderation models. Choose a model whose documentation lists Responses and text output. Your project must have access to that model. [List models](https://developers.openai.com/api/reference/resources/models/methods/list) · [Model documentation](https://developers.openai.com/api/docs/models)

The app sends requests to `https://api.openai.com/v1/responses` with `store: false`. OpenAI bills API usage separately from ChatGPT subscriptions according to the API account's usage and pricing. [API billing](https://help.openai.com/en/articles/9039756-billing-settings-in-chatgpt-vs-platform) · [Responses API](https://developers.openai.com/api/reference/resources/responses/methods/create)

OpenAI uses API data to train its models only when you explicitly opt in. Abuse monitoring logs may be retained for up to 30 days by default, with exceptions described in OpenAI’s data controls. The OpenAI Services Agreement restricts using output to develop models that compete with OpenAI’s products and services, subject to its defined exceptions. Review your applicable agreement before transferring generated examples into model training. [Data controls](https://developers.openai.com/api/docs/guides/your-data) · [OpenAI Services Agreement](https://openai.com/policies/services-agreement/)

## OpenRouter

The app sends the prompt to `https://openrouter.ai/api/v1/chat/completions`. OpenRouter routes it to a model provider. Pricing and rate limits depend on the model and your account. Review the selected provider’s logging, retention, and training policies before generating or reusing examples, along with any applicable model license. [OpenRouter FAQ](https://openrouter.ai/docs/faq) · [Data collection](https://openrouter.ai/docs/guides/privacy/data-collection)

## Ollama and Unsloth Studio

In the desktop app, start the local server, refresh Local models in Settings, then select a text model. Studio sends the request through the desktop gateway to the selected loopback server. An Unsloth Studio key, if configured, accompanies Unsloth Studio requests only. Check the local model’s license for permitted uses of its output. [Desktop setup](../desktop/README.md)
