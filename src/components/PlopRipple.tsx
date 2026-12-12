import React, {useState} from 'react';
export function usePlopRipple() {
  const [signal,setSignal] = useState(0);
  return {signal,play:()=>setSignal(n=>n+1)};
}
export function PlopRipple({signal}:{signal:number}) {
  return signal ? <span className="plop-ripple" key={signal} aria-hidden="true"><i/><i/><i/></span> : null;
}
