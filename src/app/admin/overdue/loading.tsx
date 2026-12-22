import { AdminSectionSkeleton } from '../../../components/AdminSectionSkeleton';

export default function Loading() {
  return <AdminSectionSkeleton label="Loading overdue accounts" showKpis rows={6} />;
}
