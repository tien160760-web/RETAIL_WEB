'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { useAdminContext } from '../context/AdminContext';

export default function HomePage() {
  const router = useRouter();
  const { currentUser, isAuthChecking } = useAdminContext();

  useEffect(() => {
    if (isAuthChecking) return;
    if (!currentUser) {
      router.replace('/login');
      return;
    }
    router.replace('/products');
  }, [currentUser, isAuthChecking, router]);

  return (
    <div className="min-h-screen w-full bg-[#FAFAFA] flex items-center justify-center p-4">
      <div className="polaris-card px-6 py-5 flex items-center gap-3">
        <Loader2 className="w-5 h-5 text-[#2563EB] animate-spin" />
        <p className="text-[13px] font-semibold text-[#09090B]">
          Đang chuyển hướng tới khu vực quản trị...
        </p>
      </div>
    </div>
  );
}
