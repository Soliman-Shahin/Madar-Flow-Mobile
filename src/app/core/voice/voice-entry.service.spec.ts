import { speechProviderOf, voiceFailureOf } from './voice-entry.service';

describe('voiceFailureOf', () => {
  it('sorts what the speech service says into what the person can act on', () => {
    expect(voiceFailureOf(new Error('Missing permission'))).toBe('denied');
    expect(voiceFailureOf(new Error('Insufficient permissions'))).toBe('denied');
    expect(voiceFailureOf(new Error('Speech recognition service is not available.'))).toBe('unavailable');
    expect(voiceFailureOf(new Error('No match'))).toBe('nomatch');
    expect(voiceFailureOf(new Error("Didn't understand, please try again."))).toBe('nomatch');
    expect(voiceFailureOf(new Error('No speech input'))).toBe('nomatch');
    expect(voiceFailureOf(new Error('Network error'))).toBe('failed');
    expect(voiceFailureOf('Server error')).toBe('failed');
    expect(voiceFailureOf(undefined)).toBe('failed');
  });

  it('says the audio may go to Apple on an iPhone and to Google on Android', () => {
    expect(speechProviderOf('ios')).toBe('apple');
    expect(speechProviderOf('android')).toBe('google');
  });

  it('treats the microphone being refused on an iPhone as a refusal', () => {
    expect(voiceFailureOf(new Error('User denied access to microphone'))).toBe('denied');
  });
});
