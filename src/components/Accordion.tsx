import React from 'react';
import {Icon} from './Icon';

export function Accordion({title, count, children, className = '', ...props}: Omit<React.DetailsHTMLAttributes<HTMLDetailsElement>, 'title'> & {title: React.ReactNode; count?: number}) {
  return <details {...props} className={'accordion ' + className}>
    <summary><span className="accordion-title">{title}</span>{count !== undefined && <small>{count}</small>}<Icon name="right" size={14}/></summary>
    <div className="accordion-content">{children}</div>
  </details>;
}
