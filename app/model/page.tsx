"use client";
import {Suspense} from 'react';
import {useSearchParams} from 'next/navigation';
import {ModelDetail} from '@/components/model-detail';
function RemoteModel(){const params=useSearchParams();return <ModelDetail slug={params.get('slug')||''}/>;}
export default function Page(){return <Suspense fallback={<p>Loading model…</p>}><RemoteModel/></Suspense>;}
