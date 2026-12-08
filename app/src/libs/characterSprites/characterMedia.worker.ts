import {
  type CharacterMediaReply,
  type CharacterMediaRequest,
  handleCharacterMediaRequest,
} from "@/libs/characterSprites/characterMediaDecode";

/** Worker entry for character artwork decoding; see `characterMediaClient.ts`. */
const scope = self as unknown as {
  onmessage: ((event: MessageEvent<CharacterMediaRequest>) => void) | null;
  postMessage: (message: CharacterMediaReply, transfer: Transferable[]) => void;
};

scope.onmessage = ({ data }) => {
  void handleCharacterMediaRequest(data).then(({ reply, transfer }) =>
    scope.postMessage(reply, transfer),
  );
};
