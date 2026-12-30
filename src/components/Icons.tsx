/** Line icons, drawn for this app. They take the color of the text around them. */
const Icon = ({ d, fill = false }: { d: string; fill?: boolean }) => (
  <svg viewBox="0 0 24 24" width="1.35em" height="1.35em" aria-hidden="true" fill={fill ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d={d} />
  </svg>
);

export const SearchIcon = () => <Icon d="M10.5 17a6.5 6.5 0 1 1 0-13 6.5 6.5 0 0 1 0 13ZM20 20l-4.7-4.7" />;
export const LocateIcon = () => <Icon d="M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10ZM12 2v3M12 19v3M2 12h3M19 12h3" />;
export const CloseIcon = () => <Icon d="M6 6l12 12M18 6 6 18" />;
export const BackIcon = () => <Icon d="M15 5l-7 7 7 7" />;
export const PicturesIcon = () => <Icon d="M4 5h16v14H4zM4 16l4.5-4.5 4 4L15 13l5 4.5M15.5 9h.1" />;
export const ArrowIcon = () => <Icon d="M6 9.5l6 6 6-6" />;
export const WholeIcon = () => <Icon d="M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5" />;
export const ListIcon = () => <Icon d="M8.5 6H20M8.5 12H20M8.5 18H20M4 6h.1M4 12h.1M4 18h.1" />;
export const InfoIcon = () => <Icon d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 11v5M12 7.6v.1" />;
export const RouteIcon = () => <Icon d="M12 3l9 9-9 9-9-9 9-9ZM9.5 14v-2.5h5M12.7 9.5l2 2-2 2" />;
export const CheckIcon = () => <Icon d="M5 12.5l4.5 4.5L19 7.5" />;
export const EraseIcon = () => <Icon d="M9 6h11v12H9l-6-6 6-6ZM12 10l4 4M16 10l-4 4" />;
export const PlusIcon = () => <Icon d="M12 5v14M5 12h14" />;
export const ShareIcon = () => <Icon d="M12 15V4M8 7.5 12 3.5l4 4M5 12v7h14v-7" />;
export const CameraIcon = () => <Icon d="M4 8h3.5L9 5.5h6L16.5 8H20a1 1 0 0 1 1 1v9.5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1ZM12 16.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z" />;
