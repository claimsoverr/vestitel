export interface WakeLockOptions {
  onStateChange: (active: boolean) => void;
  onError?: (error: unknown) => void;
}

export class WakeLockController {
  readonly supported: boolean;

  private readonly onStateChange: (active: boolean) => void;
  private readonly onError?: (error: unknown) => void;
  private sentinel: WakeLockSentinel | null = null;
  private desired = false;
  private requesting = false;

  constructor(options: WakeLockOptions) {
    this.supported =
      typeof navigator !== 'undefined' && 'wakeLock' in navigator;
    this.onStateChange = options.onStateChange;
    this.onError = options.onError;

    if (this.supported && typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
    }
  }

  get isActive(): boolean {
    return this.sentinel !== null && !this.sentinel.released;
  }

  setDesired(nextDesired: boolean): void {
    if (
      this.desired === nextDesired &&
      (!nextDesired || this.isActive || this.requesting)
    ) {
      return;
    }
    this.desired = nextDesired;
    if (nextDesired) {
      void this.acquire();
    } else {
      void this.release();
    }
  }

  private handleVisibilityChange = (): void => {
    if (document.visibilityState === 'visible' && this.desired) {
      void this.acquire();
    }
  };

  private async acquire(): Promise<void> {
    if (!this.supported || !this.desired || this.isActive || this.requesting) {
      return;
    }
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
      return;
    }

    this.requesting = true;
    try {
      const sentinel = await navigator.wakeLock.request('screen');
      if (!this.desired) {
        try {
          await sentinel.release();
        } catch {
          // Ignore release failures on discarded sentinel.
        }
        return;
      }

      this.sentinel = sentinel;
      sentinel.addEventListener(
        'release',
        () => {
          if (this.sentinel === sentinel) {
            this.sentinel = null;
            this.onStateChange(false);
          }
        },
        { once: true },
      );
      this.onStateChange(true);
    } catch (error) {
      this.onStateChange(false);
      if (this.desired && this.onError) {
        this.onError(error);
      }
    } finally {
      this.requesting = false;
    }
  }

  private async release(): Promise<void> {
    const current = this.sentinel;
    this.sentinel = null;
    if (!current) {
      this.onStateChange(false);
      return;
    }
    try {
      await current.release();
    } catch {
      // Ignore already-released sentinel.
    }
    this.onStateChange(false);
  }
}
