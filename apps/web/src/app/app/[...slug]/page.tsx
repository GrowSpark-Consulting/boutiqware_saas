import { ScreenPending } from '@/components/layout/screen-pending';

export default async function PendingScreen({ params }: { params: Promise<{ slug: string[] }> }) {
  const { slug } = await params;
  return <ScreenPending path={`/app/${slug.join('/')}`} />;
}
