// The end screen's second way back in: the same requeue as "Play again",
// as a different fighter.
import { ALL_CHARACTERS } from '@bash-fighter/content';
import { renderCharacterIcon } from '@bash-fighter/render';
import { characterTint } from './character-select.ts';

export class OtherFighterButton {
  /** Set by createEndScreens. */
  onPick: (characterId: string) => void = () => {};
  private readonly button: HTMLButtonElement;
  private characterId: string | null = null;

  /** Sits directly after `primary`, so Tab reaches it next. */
  constructor(primary: HTMLButtonElement, beforePick: () => void) {
    this.button = document.createElement('button');
    this.button.type = 'button';
    this.button.className = 'btn btn-secondary other-fighter-btn';
    this.button.hidden = true;
    this.button.innerHTML = `
      <img class="other-fighter-icon" alt="">
      <span class="other-fighter-text">
        <span class="other-fighter-name"></span>
        <span class="other-fighter-blurb"></span>
      </span>
    `;
    primary.insertAdjacentElement('afterend', this.button);
    this.button.addEventListener('click', () => {
      if (!this.characterId) return;
      beforePick();
      this.onPick(this.characterId);
    });
  }

  /** Shows the offer for `characterId`, or hides the button for null. */
  offer(characterId: string | null): void {
    const entry = ALL_CHARACTERS.find((c) => c.id === characterId);
    this.characterId = entry?.id ?? null;
    this.button.hidden = !entry;
    if (!entry) return;
    (this.button.querySelector('.other-fighter-name') as HTMLElement).textContent = `Play as ${entry.character.name}`;
    (this.button.querySelector('.other-fighter-blurb') as HTMLElement).textContent = entry.character.blurb ?? '';
    const icon = this.button.querySelector('img') as HTMLImageElement;
    icon.removeAttribute('src');
    void renderCharacterIcon(entry.character.name, characterTint(entry.id)).then((url) => {
      if (this.characterId === entry.id) icon.src = url;
    });
  }
}
