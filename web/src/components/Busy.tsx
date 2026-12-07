import { IconSpinner } from './icons';

/** A waiting line: spinner + what is being waited for. */
export function Busy({ strText, className = 'p-4 text-muted' }: { strText: string; className?: string }) {
  return <p role="status" className={`busy ${className}`}><IconSpinner intSize={14} />{strText}</p>;
}
