import type { HomeType } from "@/drizzle/constants";
import type { HomeArtPolygon, HomePoint } from "@/libs/homeRoomGeometry";

/**
 * Ground a figure can walk besides the measured room floors, in percent of the painting:
 * doorways, stairs and the land around the house. `blocked` is painted into a floor or lawn
 * but stands in the way. `start` is where a figure enters.
 */
// biome-ignore format: Keep measured coordinate pairs together for comparison with the painting.
export const HOME_WALK_GROUND: Record<HomeType, {
  start: HomePoint;
  ground: readonly HomeArtPolygon[];
  blocked: readonly HomeArtPolygon[];
}> = {
  NONE: {
    start: { x: 50, y: 38 },
    ground: [
      // Tent entrance behind the tied curtains (hidden by the drawn front wall).
      [[44.6, 42.5], [55, 42.5], [54.6, 52.4], [44.3, 52.4]],
      // Wooden steps at the entrance.
      [[45.2, 51.5], [54, 51.5], [54, 57.6], [45.2, 57.6]],
      // Stepping-stone path to the lower edge.
      [[45.4, 57], [53.8, 57], [54.5, 66], [54.8, 75], [56.5, 82], [56.5, 88], [59.5, 95], [58.5, 99.5], [44.5, 99.5], [46.3, 94], [45, 88], [45.2, 78], [44, 66]],
      // Lawn and the grass in front of the tent, left.
      [[7, 60], [12, 55.5], [18, 57], [27, 58], [45.8, 58], [46, 66], [45.5, 75], [42, 78], [38, 84], [37, 90], [33, 93], [26, 93.5], [21.5, 90], [20.5, 83], [13, 81], [8, 77], [5, 70]],
      // Garden soil and the grass in front of the tent, right.
      [[53.4, 57.8], [77.5, 57.8], [80.5, 58.5], [91, 61.5], [95, 72], [94.5, 82], [91.5, 88], [84, 90], [77, 93], [70, 89.5], [66, 88.5], [62, 83], [60, 77], [54.6, 74], [54, 66]],
      // Dirt track left of the tent.
      [[20.5, 16], [27.3, 16], [26.2, 30], [25.3, 41], [25, 45], [20.8, 51.2], [19, 52], [19, 58.5], [11.5, 58.5], [12, 53], [11, 47], [12.5, 44.5], [14, 41], [18, 37], [18, 30], [20.5, 24]],
      // Dirt track right of the tent.
      [[73.2, 17], [78, 17], [79.3, 24], [79.3, 30], [80, 36], [81.8, 43], [84.5, 48], [86, 54], [90, 62], [81, 62], [81, 52], [79.5, 50.5], [75.5, 43], [74.5, 30]],
    ],
    blocked: [
      // Stone at the garden edge.
      [[64.2, 63.4], [67, 63.4], [67, 66], [64.2, 66]],
      // Stone on the right track.
      [[81.2, 43], [84, 43], [84, 45.6], [81.2, 45.6]],
    ],
  },
  STUDIO_APARTMENT: {
    start: { x: 48.5, y: 45 },
    ground: [
      // Front door sill and top step.
      [[45, 52.5], [52.6, 52.5], [52.6, 58.8], [45, 58.8]],
      // Steps and the paving beside them.
      [[42.8, 58.2], [54.8, 58.2], [54.8, 66], [42.2, 66]],
      // Front path to the lower edge.
      [[42.3, 65], [55, 65], [55.2, 99.5], [41.6, 99.5]],
      // Crossing through the hedge to the lawn (no gate painted, thinnest spot).
      [[38.5, 79.6], [43.5, 79.6], [43.5, 81.8], [38.5, 81.8]],
      // Crossing through the hedge to the garden (no gate painted, thinnest spot).
      [[54, 81.2], [59, 81.2], [59, 83.4], [54, 83.4]],
      // Lawn.
      [[5, 67], [6, 64], [14.5, 63.3], [29, 63.2], [35, 67.5], [39.7, 69], [39.8, 84.5], [35, 87], [33, 93.3], [17, 93], [13, 89], [8, 86], [6, 83.5], [3.3, 81], [3.5, 74]],
      // Garden bed with its grass rim.
      [[57.5, 69.5], [62, 67.5], [66, 64], [87, 63.5], [92.5, 66], [94.3, 73], [92.5, 80], [91.5, 84.5], [87, 87], [84, 92], [76, 93.5], [66, 92.5], [62, 88.5], [59.5, 85.5], [57.5, 84.5]],
    ],
    blocked: [],
  },
  ONE_BED_APARTMENT: {
    start: { x: 48, y: 49 },
    ground: [
      // Front door sill and top step.
      [[44.9, 55.5], [52.4, 55.5], [52.4, 61.5], [44.9, 61.5]],
      // Steps and the paving beside them.
      [[43, 61.2], [54.6, 61.2], [54.9, 68.5], [42.3, 68.5]],
      // Front path to the lower edge.
      [[42.2, 67.5], [55.2, 67.5], [55.2, 99.5], [41.8, 99.5]],
      // Crossing through the hedge to the lawn (no gate painted, thinnest spot).
      [[38.5, 78.6], [43.5, 78.6], [43.5, 80.6], [38.5, 80.6]],
      // Crossing through the hedge to the garden (no gate painted, thinnest spot).
      [[54, 78.4], [59, 78.4], [59, 80.4], [54, 80.4]],
      // Lawn.
      [[4.5, 66], [11, 65], [32, 65.3], [35, 69], [39.7, 71], [39.8, 85], [36, 88], [33, 93.5], [12.5, 93.5], [10.5, 87], [9, 84], [9, 77], [5, 74], [3.7, 72]],
      // Garden bed with its grass rim.
      [[57.7, 71], [61, 69], [64, 66], [88, 65.5], [94, 71], [94.5, 78], [92.5, 84], [88, 87], [85, 91], [77, 93.3], [66, 91.5], [62, 87.5], [57.7, 84.5]],
    ],
    blocked: [
      // Wall end north of the door to room 1.
      [[55.8, 20.6], [57, 20.6], [57, 25.1], [55.8, 25.1]],
      // Wall end south of the door to room 1.
      [[55.8, 31], [57.2, 31], [57.2, 33], [55.8, 33]],
    ],
  },
  TWO_BED_HOUSE: {
    start: { x: 49.5, y: 49 },
    ground: [
      // Doorway room 1 to room 0.
      [[31.9, 33.5], [37.7, 33.5], [37.7, 36.5], [31.9, 36.5]],
      // Doorway room 2 to room 3.
      [[62.3, 33.5], [67.9, 33.5], [67.9, 36.5], [62.3, 36.5]],
      // Front door sill and top step.
      [[45.1, 56.5], [54.1, 56.5], [54.1, 63], [45.1, 63]],
      // Steps and the paving beside them.
      [[43.4, 62.8], [56.2, 62.8], [56.6, 68], [43.1, 68]],
      // Front path to the lower edge.
      [[43, 67], [56.6, 67], [56.8, 99.5], [42.5, 99.5]],
      // Crossing through the hedge to the lawn (no gate painted, thinnest spot).
      [[38.5, 82.6], [44.5, 82.6], [44.5, 84.6], [38.5, 84.6]],
      // Crossing through the hedge to the garden (no gate painted, thinnest spot).
      [[55.5, 81.8], [61, 81.8], [61, 83.8], [55.5, 83.8]],
      // Lawn.
      [[5, 74], [7.5, 69], [13, 66.5], [34, 66], [37, 69], [39.9, 71], [40, 86], [36, 88.5], [31, 93.5], [19.5, 93], [13, 89], [11, 85], [7.5, 82.5], [4.2, 79]],
      // Garden bed with its grass rim.
      [[59.3, 73], [61, 70.5], [65, 67.5], [72, 66], [86, 66], [91, 68], [94, 74], [94.2, 82], [91, 87], [86, 90], [83, 93.3], [69, 93.3], [64, 90], [61.5, 86], [59.3, 84]],
    ],
    blocked: [],
  },
  TOWN_HOUSE: {
    start: { x: 50, y: 50 },
    ground: [
      // Doorway hall - north-west room (room 1), below the open door leaf.
      [[34.8, 28.8], [39.2, 28.8], [39.2, 31.4], [34.8, 31.4]],
      // Doorway hall - south-west room (room 2), below the open door leaf.
      [[34.8, 49], [39.2, 49], [39.2, 51.9], [34.8, 51.9]],
      // Doorway hall - north-east room (room 3), below the open door leaf.
      [[60.5, 28.4], [65, 28.4], [65, 31.4], [60.5, 31.4]],
      // Doorway hall - south-east tiled room (room 4), below the open door leaf.
      [[60.5, 49], [65, 49], [65, 51.9], [60.5, 51.9]],
      // Front door and steps.
      [[46.2, 58], [53.8, 58], [53.8, 65.6], [54.7, 66.4], [54.7, 71.5], [45.1, 71.5], [45.1, 66.4], [46.2, 65.6]],
      // Front path to the gate.
      [[45.2, 70.5], [54.8, 70.5], [54.8, 90.5], [45.2, 90.5]],
      // Paving left of the steps.
      [[41.2, 66.8], [45.6, 66.8], [45.6, 72.6], [41.2, 72.6]],
      // Paving right of the steps.
      [[54.2, 66.8], [58.7, 66.8], [58.7, 72.8], [54.2, 72.8]],
      // Gap between flower and hedge from the left paving to the lawn (nothing open is painted, narrowest planting).
      [[41.4, 71.6], [43.2, 71.6], [43, 76], [41, 76]],
      // Lawn.
      [[14.8, 68.6], [29.4, 68.6], [33, 71.4], [38.6, 72.4], [39.2, 75.2], [42.4, 75.2], [42.2, 76.6], [40, 77.6], [40, 80.5], [38.2, 81.5], [38.2, 83.3], [18.6, 83.3], [18.4, 80.6], [14.4, 79.4]],
      // Grass from the right paving to the garden.
      [[57.3, 72.2], [58.8, 72.2], [59.6, 73.8], [63, 73.8], [63, 77], [57.3, 76.6]],
      // Garden bed with the grass around it.
      [[62.2, 73.6], [66.2, 71], [68, 68.6], [85, 68.6], [86.6, 73], [88.6, 75.4], [88.4, 80], [85, 81.6], [84.8, 83.3], [64.6, 83.3], [64, 80.6], [61.2, 79.6], [60.8, 76]],
      // Back door.
      [[46.6, 14], [53.4, 14], [53.4, 24.6], [46.6, 24.6]],
      // Back terrace and its step.
      [[38.2, 10.2], [43.9, 9.8], [43.9, 6.8], [56, 6.8], [56, 9.8], [61.6, 10.2], [60.1, 11.8], [59.8, 13.2], [57.8, 15], [41.4, 15], [39.8, 13.2], [39.7, 11.8]],
    ],
    blocked: [
      // Left post of the back door.
      [[43.6, 14.4], [45.6, 14.4], [45.6, 16], [43.6, 16]],
      // Right post of the back door.
      [[54.1, 14.4], [56, 14.4], [56, 16], [54.1, 16]],
    ],
  },
  MANSION: {
    start: { x: 50, y: 55 },
    ground: [
      // Doorways: west rooms, closet, east rooms.
      [[28, 43.8], [31.6, 43.8], [31.6, 45.6], [28, 45.6]],
      [[32, 55.4], [34.9, 55.4], [34.9, 57.2], [32, 57.2]],
      [[59.8, 44.6], [62.6, 44.6], [62.6, 46.5], [61.5, 46.5], [61.5, 50], [59.2, 50]],
      [[65, 44.4], [69, 44.4], [69, 46.2], [65, 46.2]],
      [[67.9, 55.6], [71.6, 55.6], [71.6, 57.4], [67.9, 57.4]],
      // Front door with its stairs, back door.
      [[46.4, 56.5], [52.4, 56.5], [52.4, 72], [46.4, 72]],
      [[46.4, 28], [51.8, 28], [51.8, 35.5], [46.4, 35.5]],
      // Front path, patio, and the lawns around the house with their patio steps.
      [[40.9, 73.2], [57, 73.2], [57, 90.5], [40.9, 90.5]],
      [[42.6, 70.8], [55, 70.8], [55, 74], [42.6, 74]],
      [[30.9, 10.4], [65.6, 10.4], [65.6, 28.4], [30.9, 28.4]],
      [[7.8, 11.8], [28.4, 11.8], [28.4, 27.4], [13.8, 27.8], [11.4, 71.8], [38, 71.8], [38, 83.6], [6.6, 83.6], [4.4, 78]],
      [[67, 11.8], [91.6, 11.8], [95.6, 78], [93.6, 83.6], [59.9, 83.6], [59.9, 71.8], [86.6, 71.8], [84.4, 27.8], [67, 27.4]],
      [[26.4, 25.6], [31.6, 25.6], [31.6, 28.2], [26.4, 28.2]],
      [[65, 25.6], [69.6, 25.6], [69.6, 28.2], [65, 28.2]],
    ],
    blocked: [
      // Fountain and gazebo.
      [[15.6, 17.2], [16.6, 15], [20.4, 15], [21.4, 17.2], [20.4, 20.4], [16.6, 20.4]],
      [[75.8, 18.6], [77.4, 11], [87, 11], [88.4, 18.6], [86.6, 23.8], [82.5, 25.4], [78.4, 23.8]],
      // Low wall between the hall and the west wing.
      [[30.7, 30], [32.4, 30], [32.4, 39.8], [41.9, 39.8], [41.9, 46.6], [40.3, 46.6], [40.3, 44.4], [32, 44.4], [32, 43.6], [30.7, 43.6]],
    ],
  },
  PALACE: {
    start: { x: 50, y: 46 },
    ground: [
      // Great hall - entrance hall (one open floor).
      [[47.4, 37.5], [52.6, 37.5], [52.6, 42], [47.4, 42]],
      // West: opening great hall - small side hall (north piece of room 5 / 6 or 9).
      [[41.2, 31.2], [43.4, 31.2], [43.4, 34], [41.2, 34]],
      // East: opening great hall - small side hall (north piece of room 5 / 6 or 9).
      [[58.8, 34], [56.6, 34], [56.6, 31.2], [58.8, 31.2]],
      // West: opening entrance hall - side hall (south piece).
      [[45.4, 46.6], [47.8, 46.6], [47.8, 49.2], [45.4, 49.2]],
      // East: opening entrance hall - side hall (south piece).
      [[54.6, 49.2], [52.2, 49.2], [52.2, 46.6], [54.6, 46.6]],
      // West: doorway side hall - upper wing room (room 2 / 6).
      [[35.2, 40.6], [37.8, 40.6], [37.8, 41.9], [35.2, 41.9]],
      // East: doorway side hall - upper wing room (room 2 / 6).
      [[64.8, 41.9], [62.2, 41.9], [62.2, 40.6], [64.8, 40.6]],
      // West: doorway upper wing room - lower wing room (room 4 / 8), beside the open door leaf.
      [[28.4, 41], [30.1, 41], [30.1, 47], [28.4, 47]],
      // East: doorway upper wing room - lower wing room (room 4 / 8), beside the open door leaf.
      [[71.6, 47], [69.9, 47], [69.9, 41], [71.6, 41]],
      // West: opening upper wing room - passage (cut piece of room 3 / 7).
      [[24, 41], [25.7, 41], [25.7, 44.5], [24, 44.5]],
      // East: opening upper wing room - passage (cut piece of room 3 / 7).
      [[76, 44.5], [74.3, 44.5], [74.3, 41], [76, 41]],
      // West: opening end room (room 3 / 7) - passage.
      [[22.4, 43.6], [24.6, 43.6], [24.6, 45.6], [22.4, 45.6]],
      // East: opening end room (room 3 / 7) - passage.
      [[77.6, 45.6], [75.4, 45.6], [75.4, 43.6], [77.6, 43.6]],
      // West: opening passage - lower wing room (room 4 / 8).
      [[25, 48.4], [28, 48.4], [28, 50.4], [25, 50.4]],
      // East: opening passage - lower wing room (room 4 / 8).
      [[75, 50.4], [72, 50.4], [72, 48.4], [75, 48.4]],
      // Front door and porch floor.
      [[48, 50], [52, 50], [52, 57.4], [53.6, 57.6], [53.8, 59.6], [46.2, 59.6], [46.4, 57.6], [48, 57.4]],
      // Front steps.
      [[46.2, 59], [53.8, 59], [54.6, 61.6], [53.4, 62.8], [46.6, 62.8], [45.4, 61.6]],
      // Front path, through the open gate leaves.
      [[45.3, 62.4], [54.7, 62.4], [53.8, 64.6], [53.8, 68], [54.2, 70], [54.2, 80.6], [52, 81], [52, 88], [55.4, 88], [55.4, 93.4], [44.6, 93.4], [44.6, 88], [48, 88], [48, 81], [45.8, 80.6], [45.8, 70], [46.2, 68], [46.2, 64.6]],
      // Back door.
      [[48, 21], [52, 21], [52, 27.6], [48, 27.6]],
      // Back terrace with the landing at the fence.
      [[34.6, 12.6], [36, 14], [43.2, 13.8], [43.8, 12], [43.8, 7.6], [56.2, 7.6], [56.2, 12], [56.8, 13.8], [64, 14], [65.4, 12.6], [65.8, 25.2], [58.4, 24.8], [58.2, 21.8], [41.8, 21.8], [41.6, 24.8], [34.2, 25.2]],
      // West: path from the terrace through the hedge gap.
      [[32.4, 18], [35.4, 18], [35.4, 19.6], [32.4, 19.6]],
      // East: path from the terrace through the hedge gap.
      [[67.6, 19.6], [64.6, 19.6], [64.6, 18], [67.6, 18]],
      // West: lawn from the back fence to the front path, with the paving around the house.
      [[8.6, 9], [33.2, 9], [33, 25], [27.6, 25.2], [23, 26.6], [21.8, 27.4], [21.8, 31], [15, 31], [12.4, 33.6], [12.4, 46], [14, 54.4], [21.8, 54.6], [21.8, 62.1], [26.6, 62.1], [27, 63.8], [39.4, 63.8], [42.2, 62], [43.2, 60.8], [43, 63], [42.2, 65], [46.4, 68.8], [46.4, 78], [42.4, 78], [40, 81], [40, 83.6], [5, 83.6], [4.8, 78]],
      // East: lawn from the back fence to the front path, with the paving around the house.
      [[91.4, 9], [66.8, 9], [67, 25], [72.4, 25.2], [77, 26.6], [78.6, 27.4], [78.6, 32.8], [84.8, 32.8], [87.6, 36], [87.8, 47], [86, 54.4], [78.2, 54.6], [78.2, 62.1], [73.4, 62.1], [73, 63.8], [60.6, 63.8], [57.8, 62], [56.8, 60.8], [57, 63], [57.8, 65], [53.6, 68.8], [53.6, 78], [57.6, 78], [60, 81], [60, 83.6], [95, 83.6], [95.2, 78]],
    ],
    blocked: [
      // Fountain with its hedge ring.
      [[16.8, 18], [18, 15], [19.4, 14], [21.6, 14], [23.2, 15], [24.3, 18], [23.4, 20.8], [21.6, 22.4], [19.4, 22.4], [17.6, 20.8]],
      // Fountain: west flower beds.
      [[19.3, 10.8], [19.4, 12.4], [16.4, 13.6], [14.9, 17], [15.2, 20], [17.2, 22.8], [19.3, 24.2], [19.2, 26], [17, 25.6], [14.4, 22.4], [13, 19.6], [13.4, 16], [15.6, 12.6]],
      // Fountain: north-east flower beds.
      [[21.8, 10.8], [24, 11], [26.8, 13.4], [27.8, 17.6], [27.4, 18.2], [25.8, 18], [25, 15.4], [23.8, 13.6], [21.8, 13]],
      // Fountain: south-east flower beds.
      [[25.4, 20], [27.4, 19.8], [27.6, 21.6], [26.8, 24.2], [25, 27], [21.8, 27], [21.6, 25.8], [21.7, 24], [24, 22.6]],
      // Gazebo with dome and steps.
      [[75.4, 8.6], [77.4, 6.4], [82, 6.4], [83.6, 8.8], [83.8, 13], [84.6, 17.6], [83, 21.6], [81.6, 24.4], [77.4, 24.4], [76, 21.6], [74.2, 17.6], [75.2, 13]],
      // Gazebo: north-west tree and flower bed.
      [[74, 9.6], [75.6, 11.4], [75.2, 14.4], [74.4, 17], [74.2, 19], [71, 18.8], [70.9, 16.6], [73, 13]],
      // Gazebo: south-west flower bed.
      [[73.2, 20], [74.6, 20], [77.2, 22], [77.2, 25.2], [75.8, 25.2], [73.4, 22.4]],
      // Gazebo: east flower beds and trees.
      [[83.8, 10], [85.2, 9.8], [87.6, 13.8], [88.2, 18.6], [86.6, 22], [83, 25.4], [81.8, 25.2], [81.8, 22], [84.4, 18.6], [84.6, 15]],
      // West: terrace: potted tree by the balustrade.
      [[35.3, 12.6], [36.9, 12.6], [36.8, 17.4], [35.3, 17.4]],
      // East: terrace: potted tree by the balustrade.
      [[64.7, 17.4], [63.2, 17.4], [63.1, 12.6], [64.7, 12.6]],
      // West: terrace: lamp and potted tree up to the wall.
      [[35.2, 18.5], [36.7, 18.5], [36.7, 25.4], [35, 25.4]],
      // East: terrace: lamp and potted tree up to the wall.
      [[65, 25.4], [63.3, 25.4], [63.3, 18.5], [64.8, 18.5]],
      // West: flower bed with cone tree and lamp beside the front path.
      [[43.1, 59.4], [44.6, 59.4], [44.6, 62.8], [46.3, 64.4], [46.2, 67.6], [44, 66.6], [42.2, 64.8], [42.8, 63.4]],
      // East: flower bed with cone tree and lamp beside the front path.
      [[57.2, 63.4], [57.8, 64.8], [56, 66.6], [53.8, 67.6], [53.7, 64.4], [55.4, 62.8], [55.4, 59.4], [56.9, 59.4]],
      // West: front gate: pillars.
      [[40.2, 80.4], [42.6, 77.2], [45.4, 77.2], [45.4, 84], [40.2, 84]],
      // East: front gate: pillars.
      [[59.8, 84], [54.6, 84], [54.6, 77.2], [57.4, 77.2], [59.8, 80.4]],
      // West: wall between end room and upper wing room (the floor data runs under it).
      [[22.9, 36], [24, 36], [24, 43.4], [22.9, 43.4]],
      // East: wall between end room and upper wing room (the floor data runs under it).
      [[77.1, 43.4], [76, 43.4], [76, 36], [77.1, 36]],
      // West: wall and post south of the end room opening.
      [[22.2, 45.9], [23.7, 45.9], [23.7, 54], [22.2, 54]],
      // East: wall and post south of the end room opening.
      [[77.8, 54], [76.3, 54], [76.3, 45.9], [77.8, 45.9]],
      // West: wall between passage and lower wing room, with the open door leaf.
      [[25.7, 42.4], [28.3, 42.4], [28.3, 46], [27.3, 46.9], [26.9, 48.2], [25.7, 48.2]],
      // East: wall between passage and lower wing room, with the open door leaf.
      [[74.3, 48.2], [73.1, 48.2], [72.7, 46.9], [71.7, 46], [71.7, 42.4], [74.3, 42.4]],
      // West: wall between passage and lower wing room, south part.
      [[25.7, 50.6], [27, 50.6], [27, 54.8], [25.7, 54.8]],
      // East: wall between passage and lower wing room, south part.
      [[74.3, 54.8], [73, 54.8], [73, 50.6], [74.3, 50.6]],
      // West: post in the corner of the great hall.
      [[42.6, 35.6], [43.8, 35.6], [43.8, 37.6], [42.6, 37.6]],
      // East: post in the corner of the great hall.
      [[57.4, 37.6], [56.2, 37.6], [56.2, 35.6], [57.4, 35.6]],
      // Trellis tree by the north-east wing.
      [[76.6, 26.8], [78.5, 26.8], [78.5, 33.2], [76.6, 33.2]],
    ],
  },
  MARSHMALLOWOPOLIS: {
    start: { x: 50, y: 46 },
    ground: [
      // Great hall - entrance hall (one open floor).
      [[47.4, 37.5], [52.6, 37.5], [52.6, 42], [47.4, 42]],
      // West: opening great hall - small side hall (north piece of room 5 / 6 or 9).
      [[41.2, 31.2], [43.4, 31.2], [43.4, 34], [41.2, 34]],
      // East: opening great hall - small side hall (north piece of room 5 / 6 or 9).
      [[58.8, 34], [56.6, 34], [56.6, 31.2], [58.8, 31.2]],
      // West: opening entrance hall - side hall (south piece).
      [[45.4, 46.6], [47.8, 46.6], [47.8, 49.2], [45.4, 49.2]],
      // East: opening entrance hall - side hall (south piece).
      [[54.6, 49.2], [52.2, 49.2], [52.2, 46.6], [54.6, 46.6]],
      // West: doorway side hall - upper wing room (room 2 / 6).
      [[35.2, 40.6], [37.8, 40.6], [37.8, 41.9], [35.2, 41.9]],
      // East: doorway side hall - upper wing room (room 2 / 6).
      [[64.8, 41.9], [62.2, 41.9], [62.2, 40.6], [64.8, 40.6]],
      // West: doorway upper wing room - lower wing room (room 4 / 8), beside the open door leaf.
      [[28.4, 41], [30.1, 41], [30.1, 47], [28.4, 47]],
      // East: doorway upper wing room - lower wing room (room 4 / 8), beside the open door leaf.
      [[71.6, 47], [69.9, 47], [69.9, 41], [71.6, 41]],
      // West: opening upper wing room - passage (cut piece of room 3 / 7).
      [[24, 41], [25.7, 41], [25.7, 44.5], [24, 44.5]],
      // East: opening upper wing room - passage (cut piece of room 3 / 7).
      [[76, 44.5], [74.3, 44.5], [74.3, 41], [76, 41]],
      // West: opening end room (room 3 / 7) - passage.
      [[22.4, 43.6], [24.6, 43.6], [24.6, 45.6], [22.4, 45.6]],
      // East: opening end room (room 3 / 7) - passage.
      [[77.6, 45.6], [75.4, 45.6], [75.4, 43.6], [77.6, 43.6]],
      // West: opening passage - lower wing room (room 4 / 8).
      [[25, 48.4], [28, 48.4], [28, 50.4], [25, 50.4]],
      // East: opening passage - lower wing room (room 4 / 8).
      [[75, 50.4], [72, 50.4], [72, 48.4], [75, 48.4]],
      // Front door and porch floor.
      [[48, 50], [52, 50], [52, 57.4], [53.6, 57.6], [53.8, 59.6], [46.2, 59.6], [46.4, 57.6], [48, 57.4]],
      // Front steps.
      [[46.2, 59], [53.8, 59], [54.6, 61.6], [53.4, 62.8], [46.6, 62.8], [45.4, 61.6]],
      // Front path, through the open gate leaves.
      [[45.3, 62.4], [54.7, 62.4], [53.8, 64.6], [53.8, 68], [54.2, 70], [54.2, 80.6], [52, 81], [52, 88], [55.4, 88], [55.4, 93.4], [44.6, 93.4], [44.6, 88], [48, 88], [48, 81], [45.8, 80.6], [45.8, 70], [46.2, 68], [46.2, 64.6]],
      // Back door.
      [[48, 21], [52, 21], [52, 27.6], [48, 27.6]],
      // Back terrace with the landing at the fence.
      [[34.6, 12.6], [36, 14], [43.2, 13.8], [43.8, 12], [43.8, 7.6], [56.2, 7.6], [56.2, 12], [56.8, 13.8], [64, 14], [65.4, 12.6], [65.8, 25.2], [58.4, 24.8], [58.2, 21.8], [41.8, 21.8], [41.6, 24.8], [34.2, 25.2]],
      // West: path from the terrace through the hedge gap.
      [[32.4, 18], [35.4, 18], [35.4, 19.6], [32.4, 19.6]],
      // East: path from the terrace through the hedge gap.
      [[67.6, 19.6], [64.6, 19.6], [64.6, 18], [67.6, 18]],
      // West: lawn from the back fence to the front path, with the paving around the house.
      [[8.6, 9], [33.2, 9], [33, 25], [27.6, 25.2], [23, 26.6], [21.8, 27.4], [21.8, 31], [15, 31], [12.4, 33.6], [12.4, 46], [14, 54.4], [21.8, 54.6], [21.8, 62.1], [26.6, 62.1], [27, 63.8], [39.4, 63.8], [42.2, 62], [43.2, 60.8], [43, 63], [42.2, 65], [46.4, 68.8], [46.4, 78], [42.4, 78], [40, 81], [40, 83.6], [5, 83.6], [4.8, 78]],
      // East: lawn from the back fence to the front path, with the paving around the house.
      [[91.4, 9], [66.8, 9], [67, 25], [72.4, 25.2], [77, 26.6], [78.6, 27.4], [78.6, 32.8], [84.8, 32.8], [87.6, 36], [87.8, 47], [86, 54.4], [78.2, 54.6], [78.2, 62.1], [73.4, 62.1], [73, 63.8], [60.6, 63.8], [57.8, 62], [56.8, 60.8], [57, 63], [57.8, 65], [53.6, 68.8], [53.6, 78], [57.6, 78], [60, 81], [60, 83.6], [95, 83.6], [95.2, 78]],
    ],
    blocked: [
      // Fountain with its hedge ring.
      [[16.8, 18], [18, 15], [19.4, 14], [21.6, 14], [23.2, 15], [24.3, 18], [23.4, 20.8], [21.6, 22.4], [19.4, 22.4], [17.6, 20.8]],
      // Fountain: west flower beds.
      [[19.3, 10.8], [19.4, 12.4], [16.4, 13.6], [14.9, 17], [15.2, 20], [17.2, 22.8], [19.3, 24.2], [19.2, 26], [17, 25.6], [14.4, 22.4], [13, 19.6], [13.4, 16], [15.6, 12.6]],
      // Fountain: north-east flower beds.
      [[21.8, 10.8], [24, 11], [26.8, 13.4], [27.8, 17.6], [27.4, 18.2], [25.8, 18], [25, 15.4], [23.8, 13.6], [21.8, 13]],
      // Fountain: south-east flower beds.
      [[25.4, 20], [27.4, 19.8], [27.6, 21.6], [26.8, 24.2], [25, 27], [21.8, 27], [21.6, 25.8], [21.7, 24], [24, 22.6]],
      // Gazebo with dome and steps.
      [[75.4, 8.6], [77.4, 6.4], [82, 6.4], [83.6, 8.8], [83.8, 13], [84.6, 17.6], [83, 21.6], [81.6, 24.4], [77.4, 24.4], [76, 21.6], [74.2, 17.6], [75.2, 13]],
      // Gazebo: north-west tree and flower bed.
      [[74, 9.6], [75.6, 11.4], [75.2, 14.4], [74.4, 17], [74.2, 19], [71, 18.8], [70.9, 16.6], [73, 13]],
      // Gazebo: south-west flower bed.
      [[73.2, 20], [74.6, 20], [77.2, 22], [77.2, 25.2], [75.8, 25.2], [73.4, 22.4]],
      // Gazebo: east flower beds and trees.
      [[83.8, 10], [85.2, 9.8], [87.6, 13.8], [88.2, 18.6], [86.6, 22], [83, 25.4], [81.8, 25.2], [81.8, 22], [84.4, 18.6], [84.6, 15]],
      // West: terrace: potted tree by the balustrade.
      [[35.3, 12.6], [36.9, 12.6], [36.8, 17.4], [35.3, 17.4]],
      // East: terrace: potted tree by the balustrade.
      [[64.7, 17.4], [63.2, 17.4], [63.1, 12.6], [64.7, 12.6]],
      // West: terrace: lamp and potted tree up to the wall.
      [[35.2, 18.5], [36.7, 18.5], [36.7, 25.4], [35, 25.4]],
      // East: terrace: lamp and potted tree up to the wall.
      [[65, 25.4], [63.3, 25.4], [63.3, 18.5], [64.8, 18.5]],
      // West: flower bed with cone tree and lamp beside the front path.
      [[43.1, 59.4], [44.6, 59.4], [44.6, 62.8], [46.3, 64.4], [46.2, 67.6], [44, 66.6], [42.2, 64.8], [42.8, 63.4]],
      // East: flower bed with cone tree and lamp beside the front path.
      [[57.2, 63.4], [57.8, 64.8], [56, 66.6], [53.8, 67.6], [53.7, 64.4], [55.4, 62.8], [55.4, 59.4], [56.9, 59.4]],
      // West: front gate: pillars.
      [[40.2, 80.4], [42.6, 77.2], [45.4, 77.2], [45.4, 84], [40.2, 84]],
      // East: front gate: pillars.
      [[59.8, 84], [54.6, 84], [54.6, 77.2], [57.4, 77.2], [59.8, 80.4]],
      // West: wall between end room and upper wing room (the floor data runs under it).
      [[22.9, 36], [24, 36], [24, 43.4], [22.9, 43.4]],
      // East: wall between end room and upper wing room (the floor data runs under it).
      [[77.1, 43.4], [76, 43.4], [76, 36], [77.1, 36]],
      // West: wall and post south of the end room opening.
      [[22.2, 45.9], [23.7, 45.9], [23.7, 54], [22.2, 54]],
      // East: wall and post south of the end room opening.
      [[77.8, 54], [76.3, 54], [76.3, 45.9], [77.8, 45.9]],
      // West: wall between passage and lower wing room, with the open door leaf.
      [[25.7, 42.4], [28.3, 42.4], [28.3, 46], [27.3, 46.9], [26.9, 48.2], [25.7, 48.2]],
      // East: wall between passage and lower wing room, with the open door leaf.
      [[74.3, 48.2], [73.1, 48.2], [72.7, 46.9], [71.7, 46], [71.7, 42.4], [74.3, 42.4]],
      // West: wall between passage and lower wing room, south part.
      [[25.7, 50.6], [27, 50.6], [27, 54.8], [25.7, 54.8]],
      // East: wall between passage and lower wing room, south part.
      [[74.3, 54.8], [73, 54.8], [73, 50.6], [74.3, 50.6]],
      // West: post in the corner of the great hall.
      [[42.6, 35.6], [43.8, 35.6], [43.8, 37.6], [42.6, 37.6]],
      // East: post in the corner of the great hall.
      [[57.4, 37.6], [56.2, 37.6], [56.2, 35.6], [57.4, 35.6]],
      // Trellis tree by the north-east wing.
      [[76.6, 26.8], [78.5, 26.8], [78.5, 33.2], [76.6, 33.2]],
    ],
  },
};
