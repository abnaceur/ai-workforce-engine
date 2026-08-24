import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  StreamableFile,
} from "@nestjs/common";
import {
  SPEECH_SYNTHESIS_SERVICE,
  SPEECH_TRANSCRIPTION_SERVICE,
} from "../tokens.js";
import {
  SpeechTranscriptionError,
  type SpeechTranscriptionService,
  type SpeechTranscriptionStatus,
} from "./speech-transcription.js";
import {
  type WebSpeechSynthesisService,
  type WebSpeechSynthesisStatus,
} from "./speech-synthesis.js";

interface AudioRequest extends AsyncIterable<Uint8Array> {
  readonly headers: Readonly<Record<string, string | string[] | undefined>>;
}

@Controller()
export class SpeechController {
  constructor(
    @Inject(SPEECH_TRANSCRIPTION_SERVICE)
    private readonly speech: SpeechTranscriptionService,
    @Inject(SPEECH_SYNTHESIS_SERVICE)
    private readonly synthesis: WebSpeechSynthesisService,
  ) {}

  @Get("settings/speech")
  status(): Promise<SpeechTranscriptionStatus> {
    return this.speech.status();
  }

  @Get("settings/speech/synthesis")
  synthesisStatus(): Promise<WebSpeechSynthesisStatus> {
    return this.synthesis.status();
  }

  @Post("workers/:workerId/speech/syntheses")
  @HttpCode(200)
  async synthesize(
    @Param("workerId", new ParseUUIDPipe({ version: "4" })) _workerId: string,
    @Body() body: { readonly text?: unknown; readonly voiceId?: unknown },
  ): Promise<StreamableFile> {
    const speech = await this.synthesis.synthesize(
      body?.text,
      body?.voiceId,
    );
    return new StreamableFile(Buffer.from(speech.audio), {
      type: speech.contentType,
      disposition: 'inline; filename="mounir-response.mp3"',
      length: speech.audio.byteLength,
    });
  }

  @Post("workers/:workerId/speech/transcriptions")
  @HttpCode(200)
  async transcribe(
    @Param("workerId", new ParseUUIDPipe({ version: "4" })) _workerId: string,
    @Headers("content-type") contentType: string | undefined,
    @Headers("x-1122-language") language: string | undefined,
    @Req() request: AudioRequest,
  ): Promise<{ readonly text: string; readonly providerId: string }> {
    const mediaType = contentType?.split(";", 1)[0]?.trim().toLowerCase();
    if (!mediaType)
      throw new SpeechTranscriptionError(
        "STT_AUDIO_INVALID",
        "Recorded audio content type is required",
      );
    const audio = await readAudio(request, this.speech.maxAudioBytes());
    return this.speech.transcribe({
      audio,
      mediaType,
      ...(language && /^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/iu.test(language)
        ? { language }
        : {}),
    });
  }
}

async function readAudio(
  request: AudioRequest,
  maximum: number,
): Promise<Uint8Array> {
  const declared = request.headers["content-length"];
  if (
    typeof declared === "string" &&
    /^\d+$/u.test(declared) &&
    Number(declared) > maximum
  )
    throw new SpeechTranscriptionError(
      "STT_AUDIO_LIMIT",
      "Recorded audio is too large",
    );
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.byteLength;
    if (size > maximum)
      throw new SpeechTranscriptionError(
        "STT_AUDIO_LIMIT",
        "Recorded audio is too large",
      );
    chunks.push(chunk);
  }
  const audio = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    audio.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return audio;
}
