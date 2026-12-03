const paths = {
  feather: 'M3 21 16 8 M6 17C3 10 11 3 21 3c-1 10-8 17-15 14Z M11 12h4',
  desk: 'M12 4h-7a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-7 M10 15l1-4 8-8 3 3-8 8-4 1Z',
  files: 'M7 5H5a2 2 0 0 0-2 2v13a1 1 0 0 0 1 1h12v-2 M8 3h8l4 4v10H8V3Z M15 3v5h5',
  book: 'M12 6C9 3 5 3 2 4v15c4-1 7-1 10 2 3-3 7-3 10-2V4c-3-1-7-1-10 2Z M12 6v15',
  cloud: 'M7 18a5 5 0 1 1 0-10 7 7 0 0 1 13 3 3.6 3.6 0 0 1-1 7H7Z',
  page: 'M5 2h9l5 5v15H5V2Z M14 2v6h5 M8 12h8 M8 16h6',
  plus: 'M12 5v14 M5 12h14',
  down: 'm6 9 6 6 6-6',
  right: 'm9 6 6 6-6 6',
  spark: 'm12 3 2.1 6.9L21 12l-6.9 2.1L12 21l-2.1-6.9L3 12l6.9-2.1L12 3Z M20 2v4 M18 4h4',
  sliders: 'M3 6h4m4 0h10 M3 12h10m4 0h4 M3 18h4m4 0h10 M7 4v4 M14 10v4 M8 16v4',
  paperclip: 'm8 13 6-6a2 2 0 1 1 3 3l-8 8a4 4 0 0 1-6-6l9-9a6 6 0 0 1 8 8l-9 9',
  edit: 'm4 16 12-12 4 4L8 20l-5 1 1-5Z M14 6l4 4',
  copy: 'M8 8h12v13H8z M16 5V2H3v14h2',
  download: 'M12 3v12m-5-5 5 5 5-5 M4 15v5h16v-5',
  menu: 'M3 6h18 M3 12h18 M3 18h18', close: 'm5 5 14 14 M19 5 5 19',
  clock: 'M12 2a10 10 0 1 0 .1 0Z M12 6v6l4 2',
  check: 'm4 12 5 5L20 6', type: 'M3 7V4h18v3 M12 4v16 M8 20h8',
  layers: 'm2 8 10-5 10 5-10 5-10-5Z M2 12l10 5 10-5 M2 16l10 5 10-5',
  lock: 'M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0v3',
  eye: 'M2 12c5-9 15-9 20 0-5 9-15 9-20 0Z M12 9a3 3 0 1 0 .1 0Z'
} as const;
export type IconName = keyof typeof paths;
export function Icon({name, size = 18}: {name: IconName; size?: number}) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]}/></svg>;
}
