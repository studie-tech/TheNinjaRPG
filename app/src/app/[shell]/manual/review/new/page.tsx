import { Suspense } from "react";
import Loader from "@/layout/Loader";
import { NewContentScreen } from "@/screens/manual/review/NewContentScreen";
export default function NewContentPage() {
  return (
    <Suspense fallback={<Loader explanation="Loading editor" />}>
      <NewContentScreen />
    </Suspense>
  );
}
