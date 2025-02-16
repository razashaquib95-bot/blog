# Instructions for running locally

### First-time installation

In order to run the Pieces VS Code Extension in development, you'll first need [Node and npm](https://nodejs.org/en/download/). You can verify that your installation was successful by running `node -v`, which will yield the version number.

Then, install [nvm](https://nvm.sh) in order to use the correct version of Node. You'll have to restart your terminal instance following installation.

Finally, run `npm i` to install necessary dependencies.

### Running the extension from source

- simply use `npm start` in order to start the extension development environment and a watch compiler.
- if you are developing on windows, you can use `npm run startWin`
- to start an extension development environment that has all user data cleared, simulating a fresh envronment, run `npm run startClean`
- to start VS Code with a clean environment (this one is a normal environment, not the extension development one), run `npm run startCleanVS`

### Installing a staging build

Once you have downloaded the 'out-vscode.vsix' file (this file is present in the artifacts of each staging / production release on GitHub)

In general the steps are:

1. make sure you have code installed on your path

- open vscode
- command + shift + p
- search 'add code to path'
- run the command (it will ask you for sudo privileges to do this)

2. run `code --install-extension /path/to/out-vscode.vsix`

You can also:

1. click onto the extensions tab in vscode
2. click the 3 dots in the top right
3. click 'install from vsix'
4. select the 'out-vscode.vsix' file that you downloaded

### Resetting user data

If you want to run the extension as if it were the first time you have installed it, i.e: when you are testing onboarding.

1. uninstall the pieces vscode extension
2. make sure that you have the `code` cli on your path
3. run vscode with the command: `code --user-data-dir /path/to/empty/dir`
4. once vscode starts up, install the pieces extension
5. from there onboarding should immediately pop up and you are good to go!

### Copilot Message Passing

This extension does a lot of message passing between the copilot webview and the extension itself.

A lot of the message passing is in order to carry out the necessary callbacks for the copilot package to work.

Messages that aren't meant for callbacks include but are not limited to: a message that the webview sends to notify the extension it is loaded, the extension will send messages when it needs to preven the copilot window from rerendering while updating the opened conversation, the extension will also send a message when actions are taken in the editor in order to create a new copilot chat, i.e: 'ask copilot', the code lens, and code actions.

Messages in the copilot webview are picked up by the `window.onmessage` function that is implemented here (in the browser):

```typescript
async function handleMessage(event: MessageEvent<any>) {
  // this happens when we internally update the conversation and don't want to rerender the view
  if (event.data === 'conversationUpdated') {
    QGPTView.lastConversationMessage = new Date();
    return;
  }
  if (event.data === 'setSentryUser') {
    setSentryUser();
    return;
  }
  // we are adding context to the current conversation
  if (
    event.data.action === 'addSnippetToContext' ||
    event.data.action === 'addAnchorToContext'
  ) {
    return addToContext(event);
  }
  const message = event.data as AppletMessageData<AppletExtensionMessageEnum>;
  // this is the 'ask copilot about' flow
  if (message.type === 'performQuery') {
    return performQuery(message);
  }

  // Messages that are bidirectional, meaning that the webview sends a message to the extension and is expecting a response get passed through here.
  // In these cases, each message is wrapped in its own promise and each message has a message id attached to it in order to pair the req / res pair
  const id = message.id;
  const handler = messageMap.get(id);
  if (message.error) {
    handler?.reject(message.error);
    initCopilot(copilotParams);
  } else {
    handler?.resolve(message.data);
  }
  messageMap.delete(id);
}
```

Messages in the copilot webview are picked up by the `webview.onmessage` function that is implemented here (node.js):

From reading this, you can see each message type is mapped to a handler function. There is some complexity involved here but this is primarily due to a complex typing system that serves for pretty good type inferencing during development.

```typescript
const messageTypeToFunction = {
  openFile: handleOpenFile,
  shareReq: handleShareReq,
  notify: handleNotify,
  loadContext: handleLoadContext,
  applicationReq: handleGetApplication,
  openLink: handleOpenLink,
  track: handleTrack,
  default: handleDefault,
  addAssetToContext: handleAddAssetToContext,
  addFileToContext: handleAddFileToContext,
  addFolderToContext: handleAddFolderToContext,
  insertAtCursor: handleInsertAtCursor,
  filterFolderReq: handleFilterFolder,
  runInTerminal: handleRunInTerminal,
  getRecentFilesReq: handleGetRecentFiles,
  acceptChanges: handleAcceptChanges,
  getWorkspacePathReq: handleGetWorkspacePaths,
  corsProxyReq: handleCorsProxy,
  updateApplicationReq: handleUpdateApplication,
  getStateReq: handleGetState,
  setStateReq: handleSetState,
};

const CopilotTypeReqToResponse = {
  [AppletWebviewMessageEnum.ShareReq]: AppletExtensionMessageEnum.ShareRes,
  [AppletWebviewMessageEnum.ApplicationReq]:
    AppletExtensionMessageEnum.ApplicationRes,
  [AppletWebviewMessageEnum.FilterFolderReq]:
    AppletExtensionMessageEnum.FilterFolderRes,
  [AppletWebviewMessageEnum.GetRecentFilesReq]:
    AppletExtensionMessageEnum.GetRecentFilesRes,
  [AppletWebviewMessageEnum.GetWorkspacePathReq]:
    AppletExtensionMessageEnum.GetWorkSpacePathRes,
  [AppletWebviewMessageEnum.GetStateReq]:
    AppletExtensionMessageEnum.GetStateRes,
};

async function handlerWrapper<T extends AppletWebviewMessageEnum>(
  message: AppletMessageData<T>,
  handler: (
    message: AppletMessageData<T>
  ) =>
    | Promise<AppletDataTypes[WebviewMsgExcludeUniEnum]>
    | void
    | Promise<void>
) {
  try {
    if (
      // messages that do not require a response
      message.type === AppletWebviewMessageEnum.Notify ||
      message.type === AppletWebviewMessageEnum.OpenFile ||
      message.type === AppletWebviewMessageEnum.LoadContext ||
      message.type === AppletWebviewMessageEnum.OpenLink ||
      message.type === AppletWebviewMessageEnum.Track ||
      message.type === AppletWebviewMessageEnum.AddAssetToContext ||
      message.type === AppletWebviewMessageEnum.AddFileToContext ||
      message.type === AppletWebviewMessageEnum.AddFolderToContext ||
      message.type === AppletWebviewMessageEnum.InsertAtCursor ||
      message.type === AppletWebviewMessageEnum.RunInTerminal ||
      message.type === AppletWebviewMessageEnum.AcceptChanges ||
      message.type === AppletWebviewMessageEnum.SetStateReq
    ) {
      return await handler(message);
    }
    const data = await handler(message);

    // there is no return data, so the message was unidirectional.
    // this could possibly be removed with conditional typings but unsure.
    if (!data) return;

    const msg: AppletMessageData<any> = {
      type: CopilotTypeReqToResponse[message.type],
      id: message.id,
      data: data,
    };
    WebViewAccumulator.copilot.executeCommand(msg);
  } catch (e) {
    sendError('id' in message ? message.id : '', e, message.type);
  }
}

/**
  Handles all incoming messages from the front end
    - acts as the backend for the Copilot webview.
  @param message: the message sent from the front end of type {@link AppletMessageData}.
*/
export async function handleMessage(
  message: AppletMessageData<AppletWebviewMessageEnum> | 'loaded'
) {
  if (message === 'loaded') return;
  const messageType = message.type; // Asserting the type here
  const handlerFunction =
    messageTypeToFunction[messageType] || messageTypeToFunction.default;
  // eslint-disable-next-line @typescript-eslint/ban-ts-comment
  //@ts-ignore i spent one hour trying to get rid of this type error this is due to be refactored to not be such a confusing time sink anyways
  handlerWrapper(message, handlerFunction);
}
```

![Bidirectional message passing](https://raw.githubusercontent.com/pieces-app/plugin_vscode/6f5f562b77301f6c5ac5664f6857ffcd48ebbc08/VS%20Code%20Message%20Passing.png?token=A7YYF2AOYILXSIXPXOBOEVDGMHIZA)

![Perform query message passing](https://raw.githubusercontent.com/pieces-app/plugin_vscode/7bb243daa4a23f49fc90eba16dbdabe55132c598/vscode%20message%20passing%202.png?token=A7YYF2EGUDRELOYWA6FOOL3GMHKKY)

### Analytics

All usage based analytics are piped through the `VSCAnalytics.getInstance().trackInteraction` function.

The analytics events that are tracked are all defined in the following enums: `VSCodeAnalyticsEnum | CopilotAnalytics | OnboardingAnalytics`

example usage:

```typescript
VSCTrackingService.getInstance().trackInteraction(
  VSCodeAnalyticsEnum.SNIPPET_TREE_ADD_LINK
);
```

### Crashlytics

The sentry SDK is initialized towards the very beginning of the application lifecycle, in the `activate` function stored in `extension.ts`.

All of the logic involving Sentry is stored in the file called `Sentry.ts`

In order to report an exception to Sentry, you should use the static function: `Sentry.exception`

For good error coverage that is simple to use as a developer, we use the `@SentryWillCatch` decorator on class methods. The decorator simply wraps the entire method in a try/catch, and will log any exception to sentry.

Here is the implementation of the @SentryWillCatch decorator

```typescript
export function SentryWillCatch(
  target: any,
  propertyKey: string,
  descriptor: PropertyDescriptor
) {
  const originalMethod = descriptor.value;

  descriptor.value = function (...args: any[]) {
    try {
      return originalMethod.apply(this, args);
    } catch (error) {
      const shouldSendToSentry =
        vscode.workspace.getConfiguration('pieces').get<boolean>('telemetry') ??
        false;
      if (!shouldSendToSentry) return;
      const sentrySent = SentryUtil.exception(error);
      console.error('Pieces for Developers sent to Sentry: ', sentrySent);
    }
  };

  return descriptor;
}
```

There is also crashlytics that is specific to the Copilot webview. This is implemented in the index.ts file of the Copilot which is also the entry point of the Copilot webview.

Errors are picked up in the webview via a `window.onerror` & `window.onunhandledrejection` handler, implemented as so:

```typescript
async function initSentry() {
  const user = await ConnectorSingleton.getInstance().userApi.userSnapshot();
  Sentry.init({
    dsn: 'https://31eb644232a045d6bf653eb649ad78e1@o552351.ingest.sentry.io/6214085',
    release: version,
  });
  if (user.user) {
    Sentry.setUser({
      id: user.user.id,
    });
  }
  Sentry.setTag('application_name', ApplicationNameEnum.VsCode);
  const application = await copilotParams.getApplication();
  if (application) {
    Sentry.setTag('application_id', application.id);
  }
  window.onunhandledrejection = (event: PromiseRejectionEvent) => {
    Sentry.captureException(event.reason);
  };
  window.onerror = (event, source, lineno, colno, error) => {
    Sentry.captureException(error);
  };
}
```
