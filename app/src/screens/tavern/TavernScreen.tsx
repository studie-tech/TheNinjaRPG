"use client";

import { useEffect } from "react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useLocalStorage } from "@/hooks/localstorage";
import { useTavernIds } from "@/hooks/useTavernActivity";
import { useTaverns } from "@/hooks/useTaverns";
import BanInfo from "@/layout/BanInfo";
import { ChatMuteButton } from "@/layout/ChatMuteButton";
import Conversation, { ConversationSkeleton } from "@/layout/Conversation";
import NavTabs from "@/layout/NavTabs";
import { UserBlacklistPopover } from "@/layout/UserBlacklistControl";
import { getContentRole } from "@/utils/permissions";
import { useRequiredUserData } from "@/utils/UserContext";

/** Full tavern conversation with channel selection and account notification controls. */
export function TavernScreen() {
  // State
  const [activeTab, setActiveTab] = useLocalStorage<string | undefined>(
    "selectedTavern2",
    undefined,
  );

  // Data
  const { data: userData } = useRequiredUserData();
  const {
    availTaverns,
    localTavern,
    canAccessGlobal,
    isLoading: isLoadingTaverns,
  } = useTaverns(userData);
  const tavernIds = useTavernIds(userData);

  const defaultTavern = canAccessGlobal ? "Global" : localTavern;
  const globalUnavailable = activeTab === "Global" && !canAccessGlobal;
  useEffect(() => {
    if (userData && (!activeTab || globalUnavailable)) setActiveTab(defaultTavern);
  }, [userData, activeTab, globalUnavailable, defaultTavern, setActiveTab]);

  // Keep the saved staff tavern while player view temporarily hides it.
  const lostAccess =
    globalUnavailable ||
    (!!activeTab && userData?.playsAsPlayer && !availTaverns.includes(activeTab));
  const conversation = !activeTab || lostAccess ? defaultTavern : activeTab;
  const tavernId = tavernIds?.find((tavern) => tavern.title === conversation)?.id;
  const convoProps = {
    refreshKey: 0,
    title: `${conversation} Tavern`,
    initialBreak: false,
    subtitle: conversation === "Global" ? "Global chat" : "Village chat",
  };

  // Blockers
  if (!userData || isLoadingTaverns) {
    return <ConversationSkeleton {...convoProps} />;
  }
  if (userData.isBanned || userData.isSilenced) return <BanInfo />;

  // Tavern selector
  const tavernSelector =
    getContentRole(userData) !== "USER" ? (
      <Select onValueChange={(e) => setActiveTab(e)}>
        <SelectTrigger>
          <SelectValue placeholder={conversation} />
        </SelectTrigger>
        <SelectContent>
          {availTaverns?.map((village, i) => (
            <SelectItem key={`${village}-${i}`} value={village}>
              {village}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    ) : (
      <NavTabs
        id="tavernSelector"
        current={conversation}
        options={availTaverns}
        setValue={setActiveTab}
      />
    );

  return (
    // A fallback must never show the inaccessible tavern's messages while it loads.
    <Conversation
      key={lostAccess ? "fallback" : "selected"}
      {...convoProps}
      convo_title={conversation}
      tavernStyling
      allowChallenge
      topRightContent={
        <div className="flex flex-row gap-1">
          {tavernSelector}
          {tavernId && (
            <ChatMuteButton
              label={conversation}
              conversationId={tavernId}
              isTavern
              variant="default"
              size="default"
            />
          )}
          <UserBlacklistPopover />
        </div>
      }
    />
  );
}
