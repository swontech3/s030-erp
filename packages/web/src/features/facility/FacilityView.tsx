'use client';

/**
 * 센터 관리(s030100010) 본문 — 좌측 트리 + 우측 내용.
 *
 * ★ 구성은 레거시 `/admin/spaces` 를 따른다: 건물 ▸ 층 ▸ {호실관리, 회의실관리} 트리와,
 *   고른 노드에 따라 갈리는 우측 4종(건물 정보 · 층 정보 · 호실 목록 · 회의실 목록).
 *
 * ★★★ 2026-12-22 — 우측 4종을 **건물 한 화면**으로 모았다 : 기본 정보 → 층별 현황(층 탭 · 층 정보 · 호실 · 회의실).
 *    트리에서 건물 · 층 · 호실관리 · 회의실관리 무엇을 골라도 이 화면이고, 고른 층의 탭이 켜진다(건물이면 첫 층).
 *    묶음은 카드 네 장(건물 · 층별 현황 · 호실관리 · 회의실관리)이고, 트리를 누르면 그 카드로 내려간다.
 *
 * ★★ **시안이 없다.** 모양은 기존 ERP 화면과 같은 디자인 토큰으로 맞췄다
 *    (`facility.module.css` 머리말). 레거시의 드래그 폭 조절은 ERP 어느 화면에도 없는
 *    상호작용이라 넣지 않았다 — 고정 2단이다.
 *
 * ★ 레거시는 우측에서 건물·층을 **바로 고쳤다**(인라인 폼). 우리는 화면일람 설계대로
 *   팝업이라, 우측은 **읽는 자리**이고 고치는 것은 [수정] 버튼이 연다.
 *
 * ★★★ 지우기는 **서버가 막는다.** 화면은 목록에 실려 온 사용 건수로 [삭제] 를 미리
 *    비활성하지만, 그것은 편의일 뿐이고 판정은 `routes/facility.ts` 다.
 *
 * =============================================================================
 * ★★ 2026-10-03 — **다른 ERP 화면과 모양을 맞췄다**
 * =============================================================================
 * 캡처해 나란히 놓고 보니 토큰만 같고 뼈대가 달랐다. 고친 것:
 *
 *   본문 제목(30px)과 **우상단 주 액션** — 입주사·계약·청구와 같은 자리다
 *   「추가」는 전부 primary — 건물·층만 ghost 라 같은 뜻의 버튼이 두 무게였다
 *   표 머리말 띠 · 14px · 금액 `₩`(청구와 **같은 함수**) · 빈 값은 전부 「—」
 *   표 안 버튼 30px — 청구의 `.btnXs` 와 같은 값이다(DS Button 은 40px 가 제일 작다)
 *   누를 수 있는 글씨(호실명·회의실명)를 **눌리게** 보이도록
 *
 * ★★ 긴 목록은 **패널 안에서 스크롤**한다(72실). 입주사·계약이 목록을 그렇게 다룬다
 *    (`.cards{flex:1;min-height:0;overflow-y:auto}`) — ERP 어디에도 페이지 나누기가
 *    없어서 여기만 만들지 않았다. 표 머리말은 `position:sticky` 로 붙여 둔다.
 *
 * ★★★ **불러오는 중과 「없음」을 가른다.** 예전에는 층을 옮기는 동안 이전 층의 호실이
 *    그대로 보이다가 바뀌었고, 회의실이 1개인데 「0개 · 등록된 회의실이 없습니다」가
 *    잠깐 떴다 — **거짓을 보여 준 것**이지 늦게 보여 준 것이 아니다.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Button, Icon, Table, TableHead, TableRow, tableCell, type IconName } from '@/components/ds';
import { BTN_XS } from '@/features/billing/BillingTable';   // ★ 2026-11-25 정한 것 5 — 줄 안 작은 단추 30px(코드 관리와 같은 방식)
import { LoadingBar } from '@/components/patterns/LoadingBar';
import { listBizAddrOf, listDepositOf } from '@swonbiz/shared/domain/space-list-display';
import {
  FacilityError,
  area,
  codeName,
  codesOf,
  dash,
  floorLabel,
  loadMeetingRooms,
  loadSpaces,
  loadTree,
  meetingRoomBlockReason,
  money,
  removeBuilding,
  removeFloor,
  removeMeetingRoom,
  removeSpace,
  spaceBlockReason,
  type Building,
  type CodeItem,
  type Floor,
  type MeetingRoom,
  type Space,
} from './facility-model';
import { BuildingDialog } from './BuildingDialog';
import { FloorDialog } from './FloorDialog';
import { SpaceDialog } from './SpaceDialog';
import { MeetingRoomDialog } from './MeetingRoomDialog';
import { KioskDeviceDialog } from './KioskDeviceDialog';
import { DeleteFacilityDialog, type DeleteKind } from './DeleteFacilityDialog';
import styles from './facility.module.css';

/** 트리에서 고른 것. 우측은 그 건물 한 화면이고, 층이 있으면 그 층 탭이 켜진다. */
type Node =
  | { kind: 'building'; buildingId: string }
  | { kind: 'floor'; buildingId: string; floorId: string }
  | { kind: 'spaces'; buildingId: string; floorId: string }
  | { kind: 'facilities'; buildingId: string; floorId: string };

/** 열려 있는 팝업. ★ 한 번에 하나다 — 둘이 겹치면 어느 쪽이 저장됐는지 읽히지 않는다. */
type Dialog =
  | { kind: 'building'; building: Building | null }
  | { kind: 'floor'; buildingId: string; floor: Floor | null }
  | { kind: 'space'; floorId: string; space: Space | null }
  | { kind: 'facility'; floorId: string; room: MeetingRoom | null }
  | { kind: 'kiosk'; facilityId: string; roomName: string }
  | { kind: 'delete'; what: DeleteKind; label: string; blocked: string | null; run: () => Promise<void> };

export function FacilityView() {
  const [buildings, setBuildings] = useState<Building[]>([]);
  const [floors, setFloors] = useState<Floor[]>([]);
  const [codes, setCodes] = useState<CodeItem[]>([]);
  const [spaces, setSpaces] = useState<Space[]>([]);
  const [rooms, setRooms] = useState<MeetingRoom[]>([]);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [node, setNode] = useState<Node | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  /** 지금 `spaces` · `rooms` 가 어느 층의 것인가. 보고 있는 층과 다르면 받아 오는 중이다(아래 `leafBusy`). */
  const [loadedFloorId, setLoadedFloorId] = useState<string | null>(null);
  /** 트리를 눌러 내려갈 카드. 내려간 뒤 비운다. */
  const jumpTo = useRef<Node['kind'] | null>(null);
  const sectionsRef = useRef<HTMLElement | null>(null);

  const refreshTree = useCallback(async () => {
    try {
      const t = await loadTree();
      setBuildings(t.buildings);
      setFloors(t.floors);
      setCodes(t.codes);
      setError(null);
      return t.buildings;
    } catch (err) {
      setError(err instanceof FacilityError ? err.message : '불러오지 못했습니다');
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  /*
   * ★ 처음 열 때는 첫 건물을 골라 둔다 — 우측에 건물 정보가 보인다(대표 지시 2026-11-15 「지금은 비어 있음」).
   *   처음 한 번만이다. 저장 · 삭제 뒤의 다시 받기(afterWrite)는 고른 것을 건드리지 않는다.
   *   트리는 펼치지 않는다 — 건물을 누르면 지금처럼 펼쳐진다.
   */
  useEffect(() => {
    void refreshTree().then((list) => {
      const first = list?.[0];
      if (first) setNode((n) => n ?? { kind: 'building', buildingId: first.buildId });
    });
  }, [refreshTree]);

  /**
   * 우측이 보여 주는 층 — 트리에서 고른 층, 건물만 골랐으면 그 건물의 첫 층. 층이 없으면 null.
   * ★ 지워진 층을 가리키고 있어도 첫 층으로 떨어진다.
   */
  const nodeFloors = node === null ? [] : floors.filter((f) => f.buildingId === node.buildingId);
  const activeFloor =
    nodeFloors.find((f) => node !== null && node.kind !== 'building' && f.floorId === node.floorId) ??
    nodeFloors[0] ??
    null;
  const activeFloorId = activeFloor?.floorId ?? null;
  /**
   * 호실·회의실을 **받아 오는 중**인가.
   *
   * ★★ 이 값이 없으면 화면이 거짓말을 한다 — 받아 오기 전의 빈 배열이나 지난 층의 목록을 이 층의 것으로
   *    그린다(2026-10-03 캡처에서 실제로 그랬다). 늦은 것보다 틀린 것이 나쁘다.
   */
  const leafBusy = activeFloorId !== null && loadedFloorId !== activeFloorId;

  /** 마지막에 부른 것만 받아들인다 — 탭을 빨리 옮기면 앞 층의 늦은 답이 뒤 층에 그려진다. */
  const leafSeq = useRef(0);

  /** 그 층의 호실 · 회의실을 함께 받는다. ★ 층을 옮길 때만 받는다 — 트리에 전부 싣지 않는다. */
  const refreshLeaf = useCallback(async (floorId: string, sameFloor: boolean) => {
    const seq = (leafSeq.current += 1);
    const [s, r] = await Promise.allSettled([loadSpaces(floorId), loadMeetingRooms(floorId)]);
    if (seq !== leafSeq.current) return;
    // ★ 못 받았으면 비운다 — 지난 층의 목록이 남지 않게. 같은 층을 다시 받던 것이면 보던 목록을 둔다
    if (s.status === 'fulfilled') setSpaces(s.value.spaces);
    else if (!sameFloor) setSpaces([]);
    if (r.status === 'fulfilled') setRooms(r.value.facilities);
    else if (!sameFloor) setRooms([]);
    const failed = s.status === 'rejected' ? s : r.status === 'rejected' ? r : null;
    if (failed) setError(failed.reason instanceof FacilityError ? failed.reason.message : '불러오지 못했습니다');
    else setError(null);
    setLoadedFloorId(floorId);
  }, []);

  useEffect(() => {
    if (activeFloorId === null) {
      leafSeq.current += 1; // 가고 있던 답을 버린다
      return;
    }
    void refreshLeaf(activeFloorId, false);
  }, [activeFloorId, refreshLeaf]);

  /** 트리에서 골랐다 — 그 카드로 내려간다. 층 탭은 `setNode` 만 부른다(보던 자리 그대로). */
  const pick = (n: Node) => {
    jumpTo.current = n.kind;
    setNode(n);
  };

  /*
   * 고른 카드의 머리를 우측 칸 맨 위로. ★ `scrollIntoView` 는 바깥(셸)까지 굴려서 쓰지 않는다.
   * ★ 회의실관리는 그 위의 호실 표 길이가 정해진 **뒤에** 내려간다 — 먼저 가면 표가 그려지며 밀려난다.
   */
  useEffect(() => {
    const box = sectionsRef.current;
    const kind = jumpTo.current;
    if (!box || kind === null || (kind === 'facilities' && leafBusy)) return;
    const card = box.querySelector<HTMLElement>(`[data-section="${kind}"]`);
    if (!card) return;
    jumpTo.current = null;
    const top = kind === 'building' ? 0 : box.scrollTop + card.getBoundingClientRect().top - box.getBoundingClientRect().top;
    box.scrollTo({ top, behavior: 'smooth' });
  }, [node, leafBusy]);

  const toggle = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  /** 저장·삭제가 끝나면 트리와 지금 보고 있는 목록을 함께 다시 받는다. */
  const afterWrite = async () => {
    setDialog(null);
    await refreshTree();
    // ★ 같은 층이라 비우지 않고 바꿔 끼운다 — 비우면 긴 화면이 줄어 보던 자리를 잃는다
    if (activeFloorId !== null) await refreshLeaf(activeFloorId, true);
  };

  const buildingOf = (id: string) => buildings.find((b) => b.buildId === id) ?? null;
  const floorOf = (id: string) => floors.find((f) => f.floorId === id) ?? null;
  const floorsOf = (buildingId: string) => floors.filter((f) => f.buildingId === buildingId);
  const building = node === null ? null : buildingOf(node.buildingId);

  /** 층 탭 — 층이 하나면 없다. */
  const floorTabs =
    nodeFloors.length > 1 ? (
      <div className={styles.tabs} role="tablist" aria-label="층">
        {nodeFloors.map((f) => (
          <button
            key={f.floorId}
            type="button"
            role="tab"
            aria-selected={f.floorId === activeFloorId}
            className={`${styles.tab}${f.floorId === activeFloorId ? ` ${styles.tabOn}` : ''}`}
            onClick={() => {
              // 트리가 접혀 있으면 펼친다 — 고른 층이 왼쪽에서도 켜져 보이게
              setExpanded((prev) => new Set(prev).add(f.buildingId));
              setNode({ kind: 'floor', buildingId: f.buildingId, floorId: f.floorId });
            }}
          >
            {floorOnce(f)}
          </button>
        ))}
      </div>
    ) : null;

  return (
    <div className={styles.page}>
      {/*
        ★ 본문 제목과 주 액션 — 입주사·계약(`.head`/`.title` 30px + 우상단 primary)과
          같은 자리다. 셸의 숨줄은 「지금 어디인가」이고, 이 줄은 「여기서 무엇을 하는가」다.
        ★★ 「건물 추가」가 트리 머리에서 **여기로 옮겨 왔다.** 같은 버튼을 두 자리에 두지
           않는다 — 화면의 주 액션은 하나이고 그 자리는 우상단이다.
      */}
      <div className={styles.head}>
        <h1 className={styles.title} data-page-title>센터 관리</h1>
        {/* ★ 2026-11-25 센터·기준관리 일관성 — 등록 = 보통 단추(자리는 그대로 — 표가 아니라 트리라 「표 위 왼쪽」이 없다) */}
        <Button size="sm" variant="ghost" onClick={() => setDialog({ kind: 'building', building: null })}>
          <Icon name="plus" size={16} />
          건물 추가
        </Button>
      </div>

      <div className={styles.body}>
      {/* ── 좌측 트리 ───────────────────────────────────────────────────── */}
      <aside className={styles.tree}>
        <div className={styles.treeHead}>
          <span className={styles.treeTitle}>
            <Icon name="building-2" size={14} />
            센터 목록
          </span>
        </div>

        <div className={styles.treeBody}>
        {loading ? <LoadingBar /> : null}
        {!loading && buildings.length === 0 ? <p className={styles.empty}>등록된 건물이 없습니다.</p> : null}

        {buildings.map((b) => {
          const open = expanded.has(b.buildId);
          const mine = floorsOf(b.buildId);
          return (
            <div key={b.buildId}>
              <button
                type="button"
                className={`${styles.node} ${node?.kind === 'building' && node.buildingId === b.buildId ? styles.nodeOn : ''}`}
                onClick={() => {
                  toggle(b.buildId);
                  pick({ kind: 'building', buildingId: b.buildId });
                }}
              >
                <Icon name={open ? 'chevron-down' : 'chevron-right'} size={12} />
                <Icon name="building-2" size={13} />
                <span className={styles.nodeLabel}>{b.name}</span>
                <span className={styles.nodeCount}>{b.floorCount}층</span>
              </button>

              {open ? (
                <div className={styles.leafWrap}>
                  {mine.length === 0 ? <p className={styles.empty}>층이 없습니다.</p> : null}
                  {mine.map((f) => {
                    const fOpen = expanded.has(f.floorId);
                    return (
                      <div key={f.floorId}>
                        <button
                          type="button"
                          className={`${styles.node} ${node?.kind === 'floor' && node.floorId === f.floorId ? styles.nodeOn : ''}`}
                          onClick={() => {
                            toggle(f.floorId);
                            pick({ kind: 'floor', buildingId: b.buildId, floorId: f.floorId });
                          }}
                        >
                          <Icon name={fOpen ? 'chevron-down' : 'chevron-right'} size={12} />
                          {/* ★ 층 아이콘이 따로 없다 — 아이콘 세트에 'layers' 가 없어 건물 아이콘을 작게 쓴다.
                              새 SVG 를 이 화면만을 위해 지어내지 않는다(디자인 자산은 시안에서 온다). */}
                          <Icon name="building-2" size={12} />
                          <span className={styles.nodeLabel}>{floorLabel(f)}</span>
                        </button>

                        {fOpen ? (
                          <div className={styles.leafWrap}>
                            <button
                              type="button"
                              className={`${styles.leaf} ${node?.kind === 'spaces' && node.floorId === f.floorId ? styles.nodeOn : ''}`}
                              onClick={() => pick({ kind: 'spaces', buildingId: b.buildId, floorId: f.floorId })}
                            >
                              <Icon name="package-open" size={12} />
                              <span className={styles.nodeLabel}>호실관리</span>
                              <span className={styles.nodeCount}>{f.spaceCount}실</span>
                            </button>
                            <button
                              type="button"
                              className={`${styles.leaf} ${node?.kind === 'facilities' && node.floorId === f.floorId ? styles.nodeOn : ''}`}
                              onClick={() => pick({ kind: 'facilities', buildingId: b.buildId, floorId: f.floorId })}
                            >
                              <Icon name="door-open" size={12} />
                              <span className={styles.nodeLabel}>회의실관리</span>
                              <span className={styles.nodeCount}>{f.facilityCount}개</span>
                            </button>
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              ) : null}
            </div>
          );
        })}
        </div>
      </aside>

      {/* ── 우측 내용 ───────────────────────────────────────────────────── */}
      {building === null ? (
        <section className={styles.panel}>
          {error ? (
            <p className={styles.error} role="alert">
              {error}
            </p>
          ) : null}
          {node === null ? (
            <PanelEmpty icon="mouse-pointer-click" lead="왼쪽에서 건물 · 층을 골라 주세요" />
          ) : loading ? null : (
            <p className={styles.hint}>건물을 찾을 수 없습니다.</p>
          )}
        </section>
      ) : (
        /* ★ 카드마다 따로 구르지 않고 이 칸 하나가 구른다. 건물을 바꾸면 맨 위부터(key) */
        <section key={building.buildId} ref={sectionsRef} className={styles.sections}>
          {error ? (
            <p className={styles.error} role="alert">
              {error}
            </p>
          ) : null}

          <div className={styles.sectionCard} data-section="building">
            <BuildingPanel
              building={building}
              floorCount={nodeFloors.length}
              onEdit={(b) => setDialog({ kind: 'building', building: b })}
              onAddFloor={(id) => setDialog({ kind: 'floor', buildingId: id, floor: null })}
              onDelete={(b) =>
                setDialog({
                  kind: 'delete',
                  what: 'building',
                  label: b.name,
                  /* ★ 층이 있으면 미리 막는다. 입주사·계약은 서버만 아는 값이라 거기서 센다. */
                  blocked:
                    b.floorCount > 0
                      ? `층 ${b.floorCount}개가 이 건물에 있어 지울 수 없습니다. 먼저 정리해 주세요`
                      : null,
                  run: async () => {
                    await removeBuilding(b.buildId);
                    setNode(null);
                    setDialog(null);
                    await refreshTree();
                  },
                })
              }
            />
          </div>

          <div className={styles.sectionCard} data-section="floor">
            {activeFloor === null ? (
              <>
                <h2 className={styles.panelTitle}>층별 현황</h2>
                <p className={styles.noFloor}>등록된 층이 없습니다</p>
              </>
            ) : (
              <FloorPanel
                floor={activeFloor}
                buildingName={building.name}
                tabs={floorTabs}
                onEdit={(f) => setDialog({ kind: 'floor', buildingId: f.buildingId, floor: f })}
                onDelete={(f) =>
                  setDialog({
                    kind: 'delete',
                    what: 'floor',
                    label: floorLabel(f),
                    blocked:
                      f.spaceCount > 0 || f.facilityCount > 0
                        ? `호실 ${f.spaceCount}실 · 회의실 ${f.facilityCount}개가 이 층에 있어 지울 수 없습니다. 먼저 정리해 주세요`
                        : null,
                    run: async () => {
                      await removeFloor(f.floorId);
                      // ★ 층을 지워도 건물 화면에 남는다 — 트리를 먼저 받아 지운 층을 다시 부르지 않는다
                      setDialog(null);
                      await refreshTree();
                      setNode({ kind: 'building', buildingId: f.buildingId });
                    },
                  })
                }
              />
            )}
          </div>

          {activeFloor !== null ? (
            <>
              <div className={styles.sectionCard} data-section="spaces">
                <SpacePanel
                  /* ★ 층이 바뀌면 검색 조건을 초기화한다 — 빈 표를 고장으로 읽지 않게. */
                  key={activeFloor.floorId}
                  floor={activeFloor}
                  codes={codes}
                  spaces={spaces}
                  busy={leafBusy}
                  onAdd={(floorId) => setDialog({ kind: 'space', floorId, space: null })}
                  onEdit={(s) => setDialog({ kind: 'space', floorId: s.floorId, space: s })}
                  onDelete={(s) =>
                    setDialog({
                      kind: 'delete',
                      what: 'space',
                      label: s.roomName ?? '호실',
                      blocked: spaceBlockReason(s),
                      run: async () => {
                        await removeSpace(s.spaceId);
                        await afterWrite();
                      },
                    })
                  }
                />
              </div>
              {/* ★ 마지막 카드도 머리가 맨 위까지 올라오도록 자리(칸 높이)를 잡아 둔다 */}
              <div className={styles.lastSection}>
                <div className={styles.sectionCard} data-section="facilities">
                  <MeetingRoomPanel
                    floor={activeFloor}
                    rooms={rooms}
                    busy={leafBusy}
                    onAdd={(floorId) => setDialog({ kind: 'facility', floorId, room: null })}
                    onEdit={(r) => setDialog({ kind: 'facility', floorId: r.floorId ?? '', room: r })}
                    onKiosk={(r) => setDialog({ kind: 'kiosk', facilityId: r.facilityId, roomName: r.name })}
                    onDelete={(r) =>
                      setDialog({
                        kind: 'delete',
                        what: 'facility',
                        label: r.name,
                        blocked: meetingRoomBlockReason(r),
                        run: async () => {
                          await removeMeetingRoom(r.facilityId);
                          await afterWrite();
                        },
                      })
                    }
                  />
                </div>
              </div>
            </>
          ) : null}
        </section>
      )}
      </div>

      {/* ── 팝업 6종 ────────────────────────────────────────────────────── */}
      {dialog?.kind === 'building' ? (
        <BuildingDialog building={dialog.building} onClose={() => setDialog(null)} onSaved={afterWrite} />
      ) : null}
      {dialog?.kind === 'floor' ? (
        <FloorDialog
          buildingId={dialog.buildingId}
          buildingName={buildingOf(dialog.buildingId)?.name ?? ''}
          floor={dialog.floor}
          onClose={() => setDialog(null)}
          onSaved={afterWrite}
        />
      ) : null}
      {dialog?.kind === 'space' ? (
        <SpaceDialog
          floorId={dialog.floorId}
          floorLabel={labelOfFloor(floorOf(dialog.floorId), buildings)}
          codes={codes}
          space={dialog.space}
          onClose={() => setDialog(null)}
          onSaved={afterWrite}
        />
      ) : null}
      {dialog?.kind === 'facility' ? (
        <MeetingRoomDialog
          floorId={dialog.floorId}
          floorLabel={placeOfFloor(floorOf(dialog.floorId), buildings)}
          room={dialog.room}
          onClose={() => setDialog(null)}
          onSaved={afterWrite}
        />
      ) : null}
      {dialog?.kind === 'kiosk' ? (
        <KioskDeviceDialog facilityId={dialog.facilityId} roomName={dialog.roomName} onClose={() => setDialog(null)} />
      ) : null}
      {dialog?.kind === 'delete' ? (
        <DeleteFacilityDialog
          kind={dialog.what}
          label={dialog.label}
          blocked={dialog.blocked}
          onClose={() => setDialog(null)}
          onDelete={dialog.run}
        />
      ) : null}
    </div>
  );
}

/** 「우리빌딩 · 3층」 — 팝업 머리에 어디를 고치는지 적는다. */
function labelOfFloor(floor: Floor | null, buildings: readonly Building[]): string {
  if (!floor) return '';
  const b = buildings.find((x) => x.buildId === floor.buildingId);
  return b ? `${b.name} · ${floorLabel(floor)}` : floorLabel(floor);
}

/**
 * 「우리빌딩 · 3층」 — 회의실 창 제목 옆 괄호(2026-12-22 erp-kiosk-one 대표 결정 「위치 한 번만」).
 * ★ 층 이름 괄호를 붙이지 않는다 — 「3층 (3층)」처럼 층이 두 번 나오던 줄을 없앴다.
 */
function placeOfFloor(floor: Floor | null, buildings: readonly Building[]): string {
  if (!floor) return '';
  const b = buildings.find((x) => x.buildId === floor.buildingId);
  return b ? `${b.name} · ${floor.floorNo}층` : `${floor.floorNo}층`;
}

// =============================================================================
// 우측 묶음 — **읽는 자리**다. 고치는 것은 팝업이 한다.
// =============================================================================

/**
 * 빈 자리 안내 — 아이콘 + 한 줄(+ 한 줄).
 *
 * ★ 입주사·계약의 `PanelEmpty` 와 **같은 모양**이다(아이콘 40px · 16px 머리줄). 글자만
 *   덩그러니 두면 「비어 있다」가 아니라 「덜 그려졌다」로 읽힌다.
 */
function PanelEmpty({ icon, lead, sub }: { icon: IconName; lead: string; sub?: string }) {
  return (
    <div className={styles.panelEmpty}>
      <span className={styles.emptyIcon}>
        <Icon name={icon} size={40} />
      </span>
      <p className={styles.emptyLead}>{lead}</p>
      {sub ? <p className={styles.emptySub}>{sub}</p> : null}
    </div>
  );
}

/**
 * 정보 표 한 쌍(이름표 | 값) — ★ 2026-12-22 한 줄에 두 쌍. `wide` 는 한 줄 전체 폭(긴 값 · 짝이 없는 칸).
 *
 * =============================================================================
 * ★★★ `<dt>`·`<dd>` 를 **`<div>` 하나로 묶는다** — 묶지 않으면 라벨과 값이 어긋난다
 * =============================================================================
 * 예전에는 둘을 그대로 내보냈다. 바깥이 3칸 격자(`.grid3`)라 **2칸짜리 쌍이 3칸에 안
 * 떨어져** 「건물주」 다음 칸에 값이 아니라 다음 라벨이 왔다(2026-10-03 캡처).
 * HTML5 는 `dl > div > (dt, dd)` 를 허용한다 — 격자 칸은 이제 쌍 하나다.
 */
function Row({
  label,
  value,
  wide = false,
  memo = false,
}: {
  label: string;
  value: string | null;
  wide?: boolean;
  memo?: boolean;
}) {
  return (
    <div className={`${styles.info}${wide || memo ? ` ${styles.infoWide}` : ''}${memo ? ` ${styles.infoMemo}` : ''}`}>
      <dt className={styles.infoLabel}>{label}</dt>
      <dd className={styles.infoValue}>{dash(value)}</dd>
    </div>
  );
}

function BuildingPanel({
  building,
  floorCount,
  onEdit,
  onAddFloor,
  onDelete,
}: {
  building: Building;
  floorCount: number;
  onEdit: (b: Building) => void;
  onAddFloor: (buildingId: string) => void;
  onDelete: (b: Building) => void;
}) {
  return (
    <>
      <div className={styles.panelHead}>
        <div>
          <h2 className={styles.panelTitle}>{building.name}</h2>
          <p className={styles.panelSub}>
            층 {floorCount}개
          </p>
        </div>
        {/* ★ 2026-11-25 센터·기준관리 일관성 — 등록 · 수정 = 보통, 삭제 = 지우기(상세 제목 줄 오른쪽 그대로) */}
        <div className={styles.actions}>
          <Button size="sm" variant="ghost" onClick={() => onAddFloor(building.buildId)}>
            <Icon name="plus" size={16} />
            층 추가
          </Button>
          <Button size="sm" variant="ghost" onClick={() => onEdit(building)}>
            건물 수정
          </Button>
          <Button size="sm" variant="danger" onClick={() => onDelete(building)}>
            건물 삭제
          </Button>
        </div>
      </div>

      <dl className={styles.infoTable}>
        <Row label="건물주" value={building.ownerName} />
        <Row label="건물주 연락처" value={building.ownerPhone} />
        <Row label="사업자등록번호" value={building.bizRegNo} />
        <Row label="센터장" value={building.centerManager} />
        <Row label="임대 계약기간" value={[building.contractFrom, building.contractTo].filter(Boolean).join(' ~ ')} wide />
        <Row label="주소" value={building.address} wide />
        <Row label="은행명" value={building.bankName} />
        <Row label="계좌번호" value={building.bankAccount} />
        <Row label="예금주" value={building.accountHolder} wide />
        {/* ★ 2026-12-22 — 비고는 맨 아래 한 줄 전체 폭 · 4줄 높이 */}
        <Row label="비고" value={building.memo} memo />
      </dl>
    </>
  );
}

function FloorPanel({
  floor,
  buildingName,
  tabs,
  onEdit,
  onDelete,
}: {
  floor: Floor;
  buildingName: string;
  /** 층 탭 — 제목 줄과 층 정보 표 사이 */
  tabs: ReactNode;
  onEdit: (f: Floor) => void;
  onDelete: (f: Floor) => void;
}) {
  const facilities = [
    floor.hasLounge ? '라운지' : null,
    floor.hasMeetingRoom ? '회의실' : null,
    floor.hasOaZone ? 'OA존' : null,
  ].filter((v): v is string => v !== null);

  return (
    <>
      <div className={styles.panelHead}>
        <div>
          <h2 className={styles.panelTitle}>층별 현황</h2>
          <p className={styles.panelSub}>
            {buildingName} · {floorOnce(floor)} · 호실 {floor.spaceCount}실 · 회의실 {floor.facilityCount}개
          </p>
        </div>
        <div className={styles.actions}>
          <Button size="sm" variant="ghost" onClick={() => onEdit(floor)}>
            층 수정
          </Button>
          {/* ★ 2026-11-25 센터·기준관리 일관성 — 삭제 = 지우기 */}
          <Button size="sm" variant="danger" onClick={() => onDelete(floor)}>
            층 삭제
          </Button>
        </div>
      </div>

      {tabs}

      <dl className={styles.infoTable}>
        {/* ★ `37.00` 이 아니라 `37` 이다 — DB 가 numeric 이라 꼬리에 0 이 붙어 온다. */}
        <Row label="평수" value={area(floor.areaSqm)} />
        <Row label="월임대료" value={money(floor.monthlyRent)} />
        <Row label="보증금" value={money(floor.deposit)} />
        <Row label="층 시설" value={facilities.join(' · ')} />
      </dl>
    </>
  );
}

/**
 * ★ 2026-11-25 센터·기준관리 일관성 — 공통 표(Table) 칸 폭.
 *   종전 `<table>` 은 칸 폭을 적지 않고(브라우저 자동) 글자 길이대로 나눴다. 그 모양을 지키려고
 *   글자 칸은 `minmax(최소, fr)` 로 늘고 줄게, 뱃지 · 단추 칸만 고정 폭으로 둔다.
 *   주소제공 72 = 「주소제공」 머리글 · 사용 88 = 가장 긴 뱃지 「사용 안 함」 · 삭제 72 = 공통 단추 sm 「삭제」.
 */
const SPACE_COLS =
  'minmax(80px, 1.2fr) minmax(72px, 1fr) minmax(64px, 0.8fr) 72px minmax(88px, 1fr) minmax(88px, 1fr) 88px 72px';

function SpacePanel({
  floor,
  codes,
  spaces,
  busy,
  onAdd,
  onEdit,
  onDelete,
}: {
  floor: Floor | null;
  codes: readonly CodeItem[];
  spaces: readonly Space[];
  /** 받아 오는 중인가. ★ 「없음」과 가른다 — 아래 주석 참고. */
  busy: boolean;
  onAdd: (floorId: string) => void;
  onEdit: (s: Space) => void;
  onDelete: (s: Space) => void;
}) {
  /*
   * 검색 조건 둘. `null` 이면 「전체」다.
   *
   * ★ 층을 옮기면 초기화된다 — `FacilityView` 가 `key={floorId}` 로 다시 만든다.
   *   3층에서 「비상주」만 보다가 4층으로 갔는데 빈 표가 나오면 고장으로 읽힌다.
   * ★★ 훅은 **이른 return 앞**에 둔다. 아래 `!floor` 는 층이 아직 안 온 순간이고,
   *    그때 훅을 건너뛰면 다음 렌더에서 훅 수가 달라져 React 가 터진다.
   */
  const [roomType, setRoomType] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  /* 한쪽 조건만 적용한 것 — **다른 쪽 칩의 수**가 이 위에서 세어진다. */
  const byType = roomType === null ? spaces : spaces.filter((s) => s.roomType === roomType);
  const byStatus = status === null ? spaces : spaces.filter((s) => s.status === status);
  /* 둘 다 적용한 것 — 표가 그리는 줄이다. */
  const visible = byType.filter((s) => status === null || s.status === status);

  if (!floor) return <p className={styles.hint}>층을 찾을 수 없습니다.</p>;
  return (
    <>
      {/* ★ 받아 오는 동안 칸 맨 위에 막대(공통 로딩바 · 2026-11-15) */}
      {busy ? <LoadingBar /> : null}
      {/*
        ★ 2026-11-25 센터·기준관리 일관성 — 건수는 검색 줄(계약구분 줄) 오른쪽 끝 「n건」으로 옮겼다(입주사 목록과 같다).
          [호실 추가] 는 표 위 왼쪽 단추 줄(보통 단추)로 옮겼다.
      */}
      <div className={styles.panelHead}>
        <div>
          <h2 className={styles.panelTitle}>호실관리 · {floorOnce(floor)}</h2>
        </div>
      </div>

      {/*
        ── 검색 조건 둘 ────────────────────────────────────────────────────
        ★★ 값은 **코드 마스터에서 읽는다**(`ROOM_TP`·`ROOM_ST`). 문자열을 박으면
           코드 테이블에 값이 하나 늘 때 이 화면만 그것을 모른다.
        ★ 모양은 청구 화면의 칩과 같다(`billing.module.css` `.chipRow`/`.chip`/`.chipOn`) —
          28px 알약 · 고른 것 하나 · 다시 누르면 꺼진다.
        ★★ 칩의 수는 **다른 조건을 적용한 뒤**의 수다. 둘이 독립이라 전체 기준으로 세면
           「1인실 10」을 눌렀는데 0줄이 나오는 일이 생긴다 — 적힌 수가 곧 보게 될 줄 수다.
      */}
      {!busy && spaces.length > 0 ? (
        <div className={styles.filters}>
          <div className={styles.filterRow}>
            <span className={styles.filterLabel}>계약구분</span>
            <div className={styles.chipRow}>
              <button
                type="button"
                className={`${styles.chip}${roomType === null ? ` ${styles.chipOn}` : ''}`}
                onClick={() => setRoomType(null)}
              >
                전체 {byStatus.length}
              </button>
              {codesOf(codes, 'ROOM_TP').map((c) => (
                <button
                  key={c.code}
                  type="button"
                  className={`${styles.chip}${roomType === c.code ? ` ${styles.chipOn}` : ''}`}
                  onClick={() => setRoomType(roomType === c.code ? null : c.code)}
                >
                  {c.name} {byStatus.filter((s) => s.roomType === c.code).length}
                </button>
              ))}
            </div>
            {/* ★ 거르는 대로 바로 바뀐다(조회 단추 없음) — 「n건」만 오른쪽 끝. 받아 오는 중에는 이 줄이 없다 */}
            <span className={styles.count}>{visible.length}건</span>
          </div>
          <div className={styles.filterRow}>
            <span className={styles.filterLabel}>호실상태</span>
            <div className={styles.chipRow}>
              <button
                type="button"
                className={`${styles.chip}${status === null ? ` ${styles.chipOn}` : ''}`}
                onClick={() => setStatus(null)}
              >
                전체 {byType.length}
              </button>
              {codesOf(codes, 'ROOM_ST').map((c) => (
                <button
                  key={c.code}
                  type="button"
                  className={`${styles.chip}${status === c.code ? ` ${styles.chipOn}` : ''}`}
                  onClick={() => setStatus(status === c.code ? null : c.code)}
                >
                  {c.name} {byType.filter((s) => s.status === c.code).length}
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : null}

      {/* 단추 줄 — 검색 줄과 표 사이 · 왼쪽(입주사 목록과 같다) */}
      <div className={styles.listBar}>
        <Button size="sm" variant="ghost" onClick={() => onAdd(floor.floorId)}>
          <Icon name="plus" size={16} />
          호실 추가
        </Button>
      </div>

      {busy ? null : spaces.length === 0 ? (
        <PanelEmpty icon="package-open" lead="등록된 호실이 없습니다" sub="[호실 추가] 로 만들어 주세요" />
      ) : visible.length === 0 ? (
        /* ★ 「호실이 없다」와 다른 말이다 — 거른 결과가 없을 뿐이다. */
        <PanelEmpty icon="search" lead="조건에 맞는 호실이 없습니다" sub="위의 조건을 바꾸거나 [전체] 를 눌러 주세요" />
      ) : (
        <div className={styles.tableWrap}>
          {/* ★ 2026-11-25 센터·기준관리 일관성 — 공통 표(Table · 머리글 아쿠아). 칸 폭은 SPACE_COLS 주석 */}
          <Table cols={SPACE_COLS}>
            <TableHead sticky>
                <span>호실명</span>
                <span>계약구분</span>
                <span>호실상태</span>
                <span className={tableCell.center}>주소제공</span>
                <span className={tableCell.right}>월임대료</span>
                <span className={tableCell.right}>예치금</span>
                <span className={tableCell.center}>사용</span>
                {/*
                  ★★★ 계약 수를 적는 칸은 **없다**(결정 2026-10-03). 호실 관리는
                       **재실여부만** 다룬다 — 지금 이 방에 누가 들어 있는가는 위의
                       「호실상태」 한 칸이 말한다(공실 · 입주중 · 예약중).

                  ★ 그 전에는 「사용 중」·「전체 이력」 두 칸이 있었다. 세는 값은 지금도
                    서버가 내려주고(`liveContracts`·`allContracts`), 「왜 못 지우는지」
                    문구에 쓴다(`deleteBlockMessage`) — 표에만 안 그린다.

                  ★ 「입주 가능 회사 수」도 여기 적지 않는다. p3 팝업의 칸이다.
                */}
                <span />
            </TableHead>
              {visible.map((s) => (
                <TableRow key={s.spaceId} muted={!s.isActive}>
                  <span className={tableCell.ellipsis}>
                    <button type="button" className={styles.rowBtn} onClick={() => onEdit(s)}>
                      {s.roomName ?? '—'}
                    </button>
                  </span>
                  <span className={tableCell.ellipsis}>{codeName(codes, 'ROOM_TP', s.roomType)}</span>
                  <span className={tableCell.ellipsis}>{codeName(codes, 'ROOM_ST', s.status)}</span>
                  <span className={tableCell.center}>
                    {/* ★ 날값 Y/N 이 아니다 — 같은 표의 「사용」과 같은 태그로 그린다.
                        ★ 2026-12-13 대표 결정 — 입주 + 지금 계약이 비상주면 「제공」, 그 밖은 호실 체크 값(`listBizAddrOf`) */}
                    <span className={`${styles.tag} ${listBizAddrOf(s) ? styles.tagOn : styles.tagOff}`}>
                      {listBizAddrOf(s) ? '제공' : '안 함'}
                    </span>
                  </span>
                  <span className={`${tableCell.right} ${styles.num}`}>{money(s.standardFee)}</span>
                  {/* ★ 2026-12-13 대표 결정 — 입주 호실은 지금 계약의 예치금, 아니면 빈칸(`listDepositOf`).
                      호실의 `deposit`(계약 기본값)은 호실 등록 창에서만 보인다 */}
                  <span className={`${tableCell.right} ${styles.num}`}>{money(listDepositOf(s))}</span>
                  <span className={tableCell.center}>
                    <span className={`${styles.tag} ${s.isActive ? styles.tagOn : styles.tagOff}`}>
                      {s.isActive ? '사용' : '사용 안 함'}
                    </span>
                  </span>
                  <span className={tableCell.center}>
                    {/* ★ 2026-11-25 일관성 — 줄 안 [삭제] = 공통 지우기 단추 · 30px(BTN_XS · 정한 것 5) */}
                    <Button size="sm" variant="danger" style={BTN_XS} onClick={() => onDelete(s)}>
                      삭제
                    </Button>
                  </span>
                </TableRow>
              ))}
          </Table>
        </div>
      )}
    </>
  );
}

/** 층 이름이 층 번호와 같으면(「3층」 · 「3」) 한 번만, 다르면 「3층 (라운지)」. */
function floorOnce(floor: Floor): string {
  const name = floor.name?.trim();
  return name === `${floor.floorNo}층` || name === floor.floorNo ? `${floor.floorNo}층` : floorLabel(floor);
}

function MeetingRoomPanel({
  floor,
  rooms,
  busy,
  onAdd,
  onEdit,
  onKiosk,
  onDelete,
}: {
  floor: Floor | null;
  rooms: readonly MeetingRoom[];
  busy: boolean;
  onAdd: (floorId: string) => void;
  onEdit: (r: MeetingRoom) => void;
  onKiosk: (r: MeetingRoom) => void;
  onDelete: (r: MeetingRoom) => void;
}) {
  if (!floor) return <p className={styles.hint}>층을 찾을 수 없습니다.</p>;
  return (
    <>
      {/* ★ 받아 오는 동안 칸 맨 위에 막대(공통 로딩바 · 2026-11-15) */}
      {busy ? <LoadingBar /> : null}
      {/* ★ 2026-12-22 — 층은 제목에 한 번만(「회의실관리 · 3층」 · 이름이 다르면 「· 3층 (라운지)」). 추가는 맨 끝 점선 카드가 연다 */}
      <div className={styles.panelHead}>
        <div>
          <h2 className={styles.panelTitle}>회의실관리 · {floorOnce(floor)}</h2>
          {busy ? null : <p className={styles.panelSub}>{rooms.length}개</p>}
        </div>
      </div>

      {/*
        ★ 2026-12-22 표 → 카드(한 줄 3장). 카드 어디를 눌러도 수정 창이 열린다 — 카드 안에 [삭제] 단추가 있어 카드 자체는
          단추로 만들지 않고(단추 안에 단추를 넣을 수 없다), 키보드는 이름 단추가 맡는다(누름이 카드로 올라간다).
        ★ 회의실이 없어도 점선 카드는 늘 있다. 받아 오는 동안은 그리지 않는다(이전 층 것이 보이지 않게).
      */}
      {busy ? null : (
        <div className={styles.roomCards}>
          {rooms.map((r) => (
            <div key={r.facilityId} className={styles.roomCard} onClick={() => onEdit(r)}>
              <div className={styles.roomCardHead}>
                <button type="button" className={styles.roomCardName} title={r.name}>
                  {r.name}
                </button>
                <span className={`${styles.tag} ${r.isReservable ? styles.tagOn : styles.tagOff}`}>
                  {r.isReservable ? '예약 받음' : '받지 않음'}
                </span>
              </div>
              <dl className={styles.roomCardRows}>
                <div>
                  <dt>수용</dt>
                  <dd>{r.capacity === null ? '—' : `${r.capacity}인`}</dd>
                </div>
                <div>
                  <dt>요금</dt>
                  <dd>{r.halfHourFee === null ? '—' : `${money(r.halfHourFee)} / 30분`}</dd>
                </div>
                <div>
                  <dt>운영</dt>
                  <dd>{[r.openTime, r.closeTime].filter(Boolean).join(' – ') || '—'}</dd>
                </div>
              </dl>
              <div className={styles.roomCardFoot}>
                <span>걸린 예약 {r.liveReservations}건</span>
                {/* 여기 누름은 카드 누름(수정 창)으로 올라가지 않는다 — 막힌 [현황판] 위를 눌러도 같다 */}
                <span className={styles.roomCardBtns} onClick={(e) => e.stopPropagation()}>
                  <Button
                    size="sm"
                    variant="ghost"
                    style={BTN_XS}
                    disabled={!r.facilityNo?.trim()}
                    onClick={() => onKiosk(r)}
                  >
                    현황판
                  </Button>
                  <Button size="sm" variant="danger" style={BTN_XS} onClick={() => onDelete(r)}>
                    삭제
                  </Button>
                </span>
              </div>
            </div>
          ))}
          <button type="button" className={styles.roomCardAdd} onClick={() => onAdd(floor.floorId)}>
            <Icon name="plus" size={16} />
            회의실 추가
          </button>
        </div>
      )}
    </>
  );
}
