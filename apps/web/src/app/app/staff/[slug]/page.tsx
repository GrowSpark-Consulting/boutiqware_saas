'use client';

import { use } from 'react';
import { StaffList } from '@/components/staff/staff-list';
import { PersonDetail } from '@/components/staff/person-detail';
import { SEGMENT_TYPE } from '@/components/staff/shared';

/** /app/staff/tailors (one role) or /app/staff/<id> (one person). */
export default function StaffSlugPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  const type = SEGMENT_TYPE[slug];
  return type ? <StaffList key={type} type={type} /> : <PersonDetail id={slug} />;
}
