import {Explorer} from '@/components/explorer';import {Suspense} from 'react';export default function Explore(){return <Suspense fallback={<p>Loading catalog…</p>}><Explorer/></Suspense>}
