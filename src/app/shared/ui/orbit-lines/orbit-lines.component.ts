import { ChangeDetectionStrategy, Component } from '@angular/core';

/** The logo's orbit behind a card: lines around a point outside it, one sphere riding one. */
@Component({
  selector: 'app-orbit-lines',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<svg viewBox="0 0 360 240" aria-hidden="true">
    <g transform="rotate(-18)">
      <ellipse rx="87.5" ry="56" opacity=".34" />
      <ellipse rx="140" ry="89.6" opacity=".285" />
      <ellipse rx="195" ry="124.8" opacity=".23" />
      <ellipse rx="252.5" ry="161.6" opacity=".175" />
      <ellipse rx="312.5" ry="200" opacity=".12" />
    </g>
    <circle class="halo" cx="132" cy="47" r="13" />
    <circle class="sphere" cx="132" cy="47" r="6" />
  </svg>`,
  // colours come from the card around it (.mf-orbit-card)
  styles: `
    :host {
      position: absolute;
      inset: 0;
      z-index: -1;
      direction: ltr;
      pointer-events: none;
    }
    :host-context([dir="ltr"]) {
      transform: scaleX(-1);
    }
    svg {
      display: block;
      width: 100%;
      // sized by the width only: on a tall card the lines run on, they do not grow under the text
      height: auto;
      overflow: visible;
    }
    ellipse {
      fill: none;
      stroke: var(--mf-hero-orbit);
      stroke-width: 1.2;
    }
    circle {
      fill: var(--mf-hero-orbit);
    }
    .halo {
      opacity: 0.18;
    }
  `,
})
export class OrbitLinesComponent {}
