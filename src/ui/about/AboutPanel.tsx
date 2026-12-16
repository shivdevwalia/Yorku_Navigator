import type { ReactNode } from 'react';
import { Modal } from '../help/Modal';
import { useHelpStore } from '../help/helpStore';

const LIBS: [string, string][] = [
  ['three.js', 'https://threejs.org'],
  ['React Three Fiber', 'https://github.com/pmndrs/react-three-fiber'],
  ['drei', 'https://github.com/pmndrs/drei'],
  ['zustand', 'https://github.com/pmndrs/zustand'],
  ['Fuse.js', 'https://www.fusejs.io'],
];

function A({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  );
}

export function AboutPanel() {
  const open = useHelpStore((s) => s.open);
  const close = useHelpStore((s) => s.close);
  return (
    <Modal label="About YorkU Navigator" onClose={close}>
      <div className="hlp-head">
        <h2 className="hlp-title">About YorkU Navigator</h2>
        <button type="button" className="hlp-x" onClick={close} aria-label="Close" data-autofocus>
          ✕
        </button>
      </div>
      <div className="hlp-scroll">
        <p className="hlp-text">
          A game-style 3D map of York University’s Keele campus: real building positions, outlines,
          heights, terrain and walkways. Search a destination, follow the glowing path, and walk
          there.
        </p>
        <p className="hlp-text hlp-warn">
          This is an unofficial student project. It is not affiliated with, endorsed by or sponsored
          by York University. Routes and room floors are approximate; check official signage and
          accessibility information before relying on them.
        </p>
        <h3 className="hlp-sub">Data</h3>
        <ul className="hlp-list">
          <li>
            © <A href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</A>,
            ODbL: building outlines, names, entrances, paths, land use, trees, points of interest.
          </li>
          <li>
            Contains information licensed under the{' '}
            <A href="https://open.toronto.ca/open-data-licence/">
              Open Government Licence – Toronto
            </A>
            : building heights from the City of Toronto 3D Massing dataset.
          </li>
          <li>
            Elevation from{' '}
            <A href="https://registry.opendata.aws/terrain-tiles/">AWS Terrain Tiles</A> (Mapzen
            Terrain Tiles; see the{' '}
            <A href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md">
              data sources
            </A>{' '}
            including USGS 3DEP and SRTM).
          </li>
        </ul>
        <h3 className="hlp-sub">Art &amp; code</h3>
        <ul className="hlp-list">
          <li>
            Characters by <A href="https://kenney.nl">Kenney</A> (CC0, public domain).
          </li>
          <li>
            Open-source libraries (MIT):{' '}
            {LIBS.map(([name, url], i) => (
              <span key={name}>
                {i > 0 && ', '}
                <A href={url}>{name}</A>
              </span>
            ))}
            .
          </li>
        </ul>
        <p className="hlp-text hlp-small">
          Your classes and progress stay in this browser (localStorage); nothing is sent anywhere.
        </p>
      </div>
      <div className="hlp-row">
        <button type="button" className="hlp-btn ghost" onClick={() => open('help')}>
          ‹ Help
        </button>
        <span className="hlp-spacer" />
        <button type="button" className="hlp-btn" onClick={close}>
          Close
        </button>
      </div>
    </Modal>
  );
}
