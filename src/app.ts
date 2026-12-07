import type { ParsedDocument, VoiceId } from './tts-engine';

export type UiMode = 'edit' | 'reader';

export interface UiSettings {
  voice: VoiceId;
  speed: number;
}

export interface UiControlsState {
  isReady: boolean;
  isSynthesizing: boolean;
  isStreaming: boolean;
  isPaused: boolean;
}

export interface SynthesizeRequestDetail {
  text: string;
  settings: UiSettings;
}

export interface SelectSentenceDetail {
  index: number;
  text: string;
  settings: UiSettings;
}

const EDIT_HINT_HTML =
  'Смяна на глас: <code>[жена]</code> / <code>[мъж]</code> · Ударение: <code>+а</code> · <code>Ctrl+Enter</code> за синтез';
const READER_HINT_TEXT = 'Кликнете върху изречение, за да прескочите директно към него';

const PLUS_VOWEL_RE = /\+([аъоуеияюАЪОУЕИЯЮ])/g;

function applyStressShortcut(
  value: string,
  cursorPosition: number
): { value: string; cursorPosition: number } | null {
  PLUS_VOWEL_RE.lastIndex = 0;
  if (!PLUS_VOWEL_RE.test(value)) {
    return null;
  }
  PLUS_VOWEL_RE.lastIndex = 0;
  const before = value.slice(0, cursorPosition).replace(PLUS_VOWEL_RE, '$1\u0301');
  const after = value.slice(cursorPosition).replace(PLUS_VOWEL_RE, '$1\u0301');
  return {
    value: before + after,
    cursorPosition: before.length,
  };
}

export class TtsAppElement extends HTMLElement {
  private rendered = false;
  private mode: UiMode = 'edit';
  private sentenceTotal = 0;
  private activeSentenceIndex: number | null = null;
  private sentenceEls = new Map<number, HTMLElement>();

  private workspaceEl!: HTMLElement;
  private modelStatusEl!: HTMLElement;
  private modelProgressEl!: HTMLProgressElement;
  private textareaEl!: HTMLTextAreaElement;
  private readerEl!: HTMLElement;
  private editModeBtn!: HTMLButtonElement;
  private readerModeBtn!: HTMLButtonElement;
  private hintEl!: HTMLElement;
  private statsEl!: HTMLElement;
  private synthBtn!: HTMLButtonElement;
  private pauseBtn!: HTMLButtonElement;
  private stopBtn!: HTMLButtonElement;
  private voiceSelect!: HTMLSelectElement;
  private speedSelect!: HTMLSelectElement;
  private runCardEl!: HTMLElement;
  private runStatusEl!: HTMLElement;
  private runProgressEl!: HTMLProgressElement;
  private errorBannerEl!: HTMLElement;

  connectedCallback(): void {
    if (this.rendered) {
      return;
    }
    this.rendered = true;

    this.innerHTML = `
      <main class="app">
        <header class="header">
          <div class="header-top">
            <h1>Вестител</h1>
            <span id="model-status" class="model-status">Зареждам…</span>
          </div>
          <progress id="model-progress" class="model-progress" max="1" value="0"></progress>
        </header>

        <div class="workspace" hidden>
          <section class="card editor-card">
            <div class="editor-toolbar">
              <div class="mode-switch" role="group" aria-label="Режим на текста">
                <button type="button" class="mode-btn is-active" data-mode="edit" aria-pressed="true">Редактор</button>
                <button type="button" class="mode-btn" data-mode="reader" aria-pressed="false">Четец</button>
              </div>
            </div>
            <textarea
              class="text-input"
              aria-label="Текст за синтез"
              placeholder="Въведете или поставете дълъг текст на български…"
            ></textarea>
            <div class="reader-view" role="region" aria-label="Четец" hidden></div>
            <div class="editor-footer">
              <span class="hint">${EDIT_HINT_HTML}</span>
              <span class="stats" aria-live="polite">0 думи · 0 знака</span>
            </div>
          </section>

          <section class="controls-wrapper">
            <div class="controls-bar">
              <button type="button" class="btn btn-primary" data-action="synth" disabled>Зарежда се…</button>
              <button type="button" class="btn btn-secondary" data-action="pause" disabled>Пауза</button>
              <button type="button" class="btn btn-secondary" data-action="stop" disabled>Спри</button>
            </div>

            <div class="settings-bar">
              <label class="setting-field">
                <span>Глас</span>
                <select data-setting="voice" disabled>
                  <option value="woman">Женски</option>
                  <option value="man">Мъжки</option>
                </select>
              </label>

              <label class="setting-field">
                <span>Скорост</span>
                <select data-setting="speed">
                  <option value="0.75">0,75×</option>
                  <option value="0.9">0,9×</option>
                  <option value="1" selected>1,0×</option>
                  <option value="1.1">1,1×</option>
                  <option value="1.25">1,25×</option>
                  <option value="1.5">1,5×</option>
                  <option value="1.75">1,75×</option>
                  <option value="2">2,0×</option>
                  <option value="2.5">2,5×</option>
                </select>
              </label>
            </div>
          </section>

          <section class="card player-card" hidden>
            <div class="player-header">
              <span class="run-status"></span>
            </div>
            <progress class="run-progress" max="1" value="0"></progress>
          </section>
        </div>

        <p id="error-banner" class="error-banner" role="alert" hidden></p>
      </main>
    `;

    this.workspaceEl = this.querySelector('.workspace') as HTMLElement;
    this.modelStatusEl = this.querySelector('#model-status') as HTMLElement;
    this.modelProgressEl = this.querySelector('#model-progress') as HTMLProgressElement;
    this.textareaEl = this.querySelector('.text-input') as HTMLTextAreaElement;
    this.readerEl = this.querySelector('.reader-view') as HTMLElement;
    this.editModeBtn = this.querySelector('[data-mode="edit"]') as HTMLButtonElement;
    this.readerModeBtn = this.querySelector('[data-mode="reader"]') as HTMLButtonElement;
    this.hintEl = this.querySelector('.hint') as HTMLElement;
    this.statsEl = this.querySelector('.stats') as HTMLElement;
    this.synthBtn = this.querySelector('[data-action="synth"]') as HTMLButtonElement;
    this.pauseBtn = this.querySelector('[data-action="pause"]') as HTMLButtonElement;
    this.stopBtn = this.querySelector('[data-action="stop"]') as HTMLButtonElement;
    this.voiceSelect = this.querySelector('[data-setting="voice"]') as HTMLSelectElement;
    this.speedSelect = this.querySelector('[data-setting="speed"]') as HTMLSelectElement;
    this.runCardEl = this.querySelector('.player-card') as HTMLElement;
    this.runStatusEl = this.querySelector('.run-status') as HTMLElement;
    this.runProgressEl = this.querySelector('.run-progress') as HTMLProgressElement;
    this.errorBannerEl = this.querySelector('#error-banner') as HTMLElement;

    this.bindEvents();
    this.updateStats();
  }

  getText(): string {
    return this.textareaEl.value;
  }

  setMode(mode: UiMode): void {
    this.mode = mode;
    const isReader = mode === 'reader';
    this.textareaEl.hidden = isReader;
    this.readerEl.hidden = !isReader;

    this.editModeBtn.classList.toggle('is-active', !isReader);
    this.editModeBtn.setAttribute('aria-pressed', String(!isReader));
    this.readerModeBtn.classList.toggle('is-active', isReader);
    this.readerModeBtn.setAttribute('aria-pressed', String(isReader));

    if (isReader) {
      this.hintEl.textContent = READER_HINT_TEXT;
    } else {
      this.hintEl.innerHTML = EDIT_HINT_HTML;
    }

    this.updateStats();
  }

  renderDocument(doc: ParsedDocument): void {
    this.sentenceEls.clear();
    this.activeSentenceIndex = null;
    this.sentenceTotal = doc.sentences.length;

    const fragment = document.createDocumentFragment();
    let currentParagraphIndex = -1;
    let currentParagraphEl: HTMLParagraphElement | null = null;

    for (const sentence of doc.sentences) {
      if (sentence.paragraphIndex !== currentParagraphIndex || !currentParagraphEl) {
        currentParagraphIndex = sentence.paragraphIndex;
        currentParagraphEl = document.createElement('p');
        currentParagraphEl.className = 'reader-paragraph';
        currentParagraphEl.dataset.paragraph = String(currentParagraphIndex);
        fragment.appendChild(currentParagraphEl);
      } else {
        currentParagraphEl.appendChild(document.createTextNode(' '));
      }

      const span = document.createElement('span');
      span.className = 'reader-sentence';
      span.setAttribute('role', 'button');
      span.tabIndex = 0;
      span.dataset.index = String(sentence.index);
      span.textContent = sentence.displayText;

      this.sentenceEls.set(sentence.index, span);
      currentParagraphEl.appendChild(span);
    }

    this.readerEl.replaceChildren(fragment);
    this.updateStats();
  }

  setActiveSentence(
    index: number | null,
    options?: { loading?: boolean; scroll?: boolean }
  ): void {
    if (this.activeSentenceIndex !== null) {
      const prevEl = this.sentenceEls.get(this.activeSentenceIndex);
      if (prevEl) {
        prevEl.classList.remove('is-active', 'is-loading');
        prevEl.removeAttribute('aria-current');
        const prevParagraph = prevEl.closest('.reader-paragraph');
        if (prevParagraph) {
          prevParagraph.classList.remove('has-active');
        }
      }
    }

    this.activeSentenceIndex = index;

    if (index !== null) {
      const nextEl = this.sentenceEls.get(index);
      if (nextEl) {
        const className = options?.loading ? 'is-loading' : 'is-active';
        nextEl.classList.add(className);
        nextEl.setAttribute('aria-current', 'true');
        const nextParagraph = nextEl.closest('.reader-paragraph');
        if (nextParagraph) {
          nextParagraph.classList.add('has-active');
        }
        if (options?.scroll !== false && this.mode === 'reader') {
          this.scrollReaderToSentence(nextEl);
        }
      }
    }

    this.updateStats();
  }

  getSettings(): UiSettings {
    const voice: VoiceId = this.voiceSelect.value === 'man' ? 'man' : 'woman';
    const rawSpeed = Number(this.speedSelect.value);
    const speed = Number.isFinite(rawSpeed) ? rawSpeed : 1;
    return {
      voice,
      speed,
    };
  }

  setModelStatus(message: string | null, progress?: number): void {
    if (!message) {
      this.modelStatusEl.textContent = '';
      this.modelStatusEl.hidden = true;
      this.modelProgressEl.hidden = true;
      return;
    }
    this.modelStatusEl.hidden = false;
    this.modelStatusEl.textContent = message;
    if (progress === undefined) {
      this.modelProgressEl.hidden = true;
    } else {
      this.modelProgressEl.hidden = false;
      this.modelProgressEl.value = Math.max(0, Math.min(1, progress));
    }
  }

  setModelReady(voices: VoiceId[]): void {
    this.setModelStatus(null);
    this.showError(null);
    this.workspaceEl.hidden = false;
    const singleVoice = voices.length < 2;
    this.voiceSelect.disabled = singleVoice;
    if (singleVoice) {
      this.voiceSelect.value = 'woman';
    }
  }

  setModelError(message: string): void {
    this.workspaceEl.hidden = true;
    this.setModelStatus(null);
    this.showError(message);
  }

  setControlsState(state: UiControlsState): void {
    if (!state.isReady) {
      this.synthBtn.disabled = true;
      this.synthBtn.textContent = 'Зарежда се…';
      this.pauseBtn.disabled = true;
      this.pauseBtn.textContent = 'Пауза';
      this.stopBtn.disabled = true;
      return;
    }

    const isRunning = state.isSynthesizing || state.isStreaming;
    this.synthBtn.disabled = false;
    this.synthBtn.textContent = isRunning ? 'Отначало' : 'Синтезирай';
    this.pauseBtn.disabled = !state.isStreaming;
    this.pauseBtn.textContent = state.isPaused ? 'Продължи' : 'Пауза';
    this.stopBtn.disabled = !state.isSynthesizing && !state.isStreaming;
  }

  setRun(message: string | null, current?: number, total?: number): void {
    if (message === null) {
      this.runCardEl.hidden = true;
      this.runStatusEl.textContent = '';
      return;
    }

    this.runCardEl.hidden = false;
    this.runStatusEl.textContent = message;

    if (current !== undefined && total !== undefined) {
      this.runProgressEl.hidden = false;
      this.runProgressEl.max = Math.max(1, total);
      this.runProgressEl.value = Math.min(current, total);
      return;
    }

    const isFinished = message === 'Готово' || message === 'Спряно';
    if (isFinished) {
      this.runProgressEl.hidden = true;
    } else {
      this.runProgressEl.hidden = false;
      this.runProgressEl.removeAttribute('value');
      this.runProgressEl.max = 1;
    }
  }

  showError(message: string | null): void {
    if (!message) {
      this.errorBannerEl.hidden = true;
      this.errorBannerEl.textContent = '';
      return;
    }
    this.errorBannerEl.textContent = message;
    this.errorBannerEl.hidden = false;
  }

  private bindEvents(): void {
    this.textareaEl.addEventListener('input', () => {
      const shortcut = applyStressShortcut(
        this.textareaEl.value,
        this.textareaEl.selectionStart
      );
      if (shortcut) {
        this.textareaEl.value = shortcut.value;
        this.textareaEl.setSelectionRange(shortcut.cursorPosition, shortcut.cursorPosition);
      }
      this.updateStats();
      this.dispatchEvent(new CustomEvent('tts-text-change', { bubbles: true }));
    });

    this.editModeBtn.addEventListener('click', () => {
      if (this.mode !== 'edit') {
        this.dispatchEvent(
          new CustomEvent<{ mode: UiMode }>('tts-mode-change', {
            bubbles: true,
            detail: { mode: 'edit' },
          })
        );
      }
    });

    this.readerModeBtn.addEventListener('click', () => {
      if (this.mode !== 'reader') {
        this.dispatchEvent(
          new CustomEvent<{ mode: UiMode }>('tts-mode-change', {
            bubbles: true,
            detail: { mode: 'reader' },
          })
        );
      }
    });

    const emitSentenceSelect = (target: EventTarget | null): void => {
      if (!(target instanceof Element)) {
        return;
      }
      const sentenceEl = target.closest<HTMLElement>('.reader-sentence');
      if (!sentenceEl) {
        return;
      }
      const index = Number(sentenceEl.dataset.index);
      if (!Number.isInteger(index) || index < 0) {
        return;
      }
      this.showError(null);
      this.dispatchEvent(
        new CustomEvent<SelectSentenceDetail>('tts-select-sentence', {
          bubbles: true,
          detail: {
            index,
            text: this.textareaEl.value,
            settings: this.getSettings(),
          },
        })
      );
    };

    this.readerEl.addEventListener('click', (event) => {
      emitSentenceSelect(event.target);
    });

    this.readerEl.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        emitSentenceSelect(event.target);
      }
    });

    this.textareaEl.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        this.emitSynthesize();
      }
    });

    this.synthBtn.addEventListener('click', () => {
      this.emitSynthesize();
    });

    this.pauseBtn.addEventListener('click', () => {
      this.dispatchEvent(new CustomEvent('tts-pause-toggle', { bubbles: true }));
    });

    this.stopBtn.addEventListener('click', () => {
      this.dispatchEvent(new CustomEvent('tts-stop', { bubbles: true }));
    });

    const emitSettings = (): void => {
      this.dispatchEvent(
        new CustomEvent<UiSettings>('tts-settings-change', {
          bubbles: true,
          detail: this.getSettings(),
        })
      );
    };

    this.voiceSelect.addEventListener('change', emitSettings);
    this.speedSelect.addEventListener('change', emitSettings);
  }

  private emitSynthesize(): void {
    const text = this.textareaEl.value.trim();
    if (text.length === 0) {
      this.showError('Въведете текст за синтез.');
      this.textareaEl.focus();
      return;
    }
    this.showError(null);
    this.dispatchEvent(
      new CustomEvent<SynthesizeRequestDetail>('tts-synthesize', {
        bubbles: true,
        detail: {
          text,
          settings: this.getSettings(),
        },
      })
    );
  }

  private updateStats(): void {
    if (this.mode === 'reader') {
      if (this.activeSentenceIndex !== null && this.sentenceTotal > 0) {
        this.statsEl.textContent = `Изречение ${this.activeSentenceIndex + 1} от ${this.sentenceTotal}`;
        return;
      }
      const label = this.sentenceTotal === 1 ? 'изречение' : 'изречения';
      this.statsEl.textContent = `${this.sentenceTotal} ${label}`;
      return;
    }

    const value = this.textareaEl.value;
    const trimmed = value.trim();
    const words = trimmed.length > 0 ? trimmed.split(/\s+/).length : 0;
    const chars = value.length;
    const wordLabel = words === 1 ? 'дума' : 'думи';
    const charLabel = chars === 1 ? 'знак' : 'знака';
    this.statsEl.textContent = `${words} ${wordLabel} · ${chars} ${charLabel}`;
  }

  private scrollReaderToSentence(sentenceEl: HTMLElement): void {
    const containerRect = this.readerEl.getBoundingClientRect();
    if (containerRect.height <= 0) {
      return;
    }
    const elRect = sentenceEl.getBoundingClientRect();
    const margin = Math.min(48, containerRect.height * 0.2);
    const isAbove = elRect.top < containerRect.top + margin;
    const isBelow = elRect.bottom > containerRect.bottom - margin;
    if (!isAbove && !isBelow) {
      return;
    }
    const targetTop =
      this.readerEl.scrollTop +
      (elRect.top - containerRect.top) -
      containerRect.height / 2 +
      elRect.height / 2;
    this.readerEl.scrollTo({
      top: Math.max(0, targetTop),
      behavior: 'smooth',
    });
  }
}

export function registerTtsApp(): void {
  if (!customElements.get('tts-app')) {
    customElements.define('tts-app', TtsAppElement);
  }
}
