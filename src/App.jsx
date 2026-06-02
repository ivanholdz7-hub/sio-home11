import React, { useState, useMemo, useRef, useEffect } from 'react';
import { ArrowLeft, ArrowRight, AlertTriangle, Download, Save, Camera, Trash2, Check, HelpCircle, FileText, MessageCircle, Droplet, Zap, Flame, Home as HomeIcon, Wrench, ChevronDown, ChevronUp, Lightbulb, Plus, Shield, Phone, Refrigerator } from 'lucide-react';

// ============================================================================
// CONSTANTS (must be declared before RULES, which references them)
// ============================================================================
const PROPERTY_TYPES = ["flat","house","bungalow","other"];
const ROOMS = ["kitchen","bathroom","bedroom","hallway","living room","loft","outside","roof","other"];

// Context-aware room filtering: returns the rooms most likely to apply for a given category + issue type.
// "other" is always included as an escape hatch so users never hit a dead-end.
// Context-aware placeholder text for the "Describe what's happening" textarea.
// Realistic homeowner-voice examples per issue type, falls back to a category default,
// then to a generic prompt. Keep these short (under 110 chars) to feel like a hint, not a script.
function descriptionPlaceholder(category, issueType) {
  const map = {
    plumbing: {
      leak: "e.g. Water under the sink after using the dishwasher. Noticed yesterday. Towel is damp by morning.",
      toilet: "e.g. Toilet won't flush properly since the weekend. Have to hold the handle down for ages.",
      tap: "e.g. Kitchen mixer tap dripping constantly from the spout. Been getting worse over a couple of weeks.",
      radiator: "e.g. Bedroom radiator stays cold at the top, hot at the bottom. Been like it since the heating came back on."
    },
    boiler_install: {
      install: ["kitchen", "utility", "airing cupboard", "loft", "garage", "bedroom", "outside", "other"],
    },
    boiler_install: {
      general: "e.g. Current boiler is 15 years old, losing pressure, want a new combi. Prefer Worcester Bosch if possible."
    },
    boiler: {
      gas_smell: "e.g. Strong gas smell near the boiler since this morning. Have opened the windows and left the property.",
      no_hot_water: "e.g. No hot water at the taps since this morning. Heating still works fine. Boiler looks like it's running.",
      low_pressure: "e.g. Boiler pressure has dropped to 0.5 again. Topped it up last week and it's gone again.",
      fault_code: "e.g. Boiler showing F22 since this morning. No hot water. Tried the reset button twice.",
      heating: "e.g. Radiators warm upstairs but lounge downstairs stays cold. Boiler comes on normally."
    },
    electrical: {
      socket: "e.g. Kitchen socket made a bang and there's a small burn mark on the wall. Turned it off at the fuse board.",
      light: "e.g. Hallway light keeps flickering then going out. Changed the bulb already, didn't help.",
      wiring: "e.g. Want to add two double sockets in the lounge. House was rewired around 2010 we think.",
      fuse_board: "e.g. Fuse board trips every time the washing machine starts a spin cycle. Ceramic fuses, looks old."
    },
    roofing: {
      general: "e.g. Tile blew off in last night's storm, water coming through the bedroom ceiling during heavy rain."
    },
    appliance: {
      washing_machine: "e.g. Washing machine won't drain. Clothes are sitting in water. Tried the filter but it's clean. Bosch, about 4 years old.",
      tumble_dryer: "e.g. Dryer runs but clothes come out damp. Takes two cycles to dry anything. No error code showing.",
      dishwasher: "e.g. Dishwasher leaking from the bottom during the wash cycle. Water pooling under the kickplate. Bosch, integrated.",
      fridge_freezer: "e.g. Fridge not cooling, freezer still fine. Food going warm. Making a clicking noise every few minutes.",
      oven: "e.g. Oven heats up but the fan doesn't spin. Top element works fine. Neff built-in, about 6 years old."
    },
  };
  if (map[category] && map[category][issueType]) return map[category][issueType];
  if (map[category] && map[category].general) return map[category].general;
  return "e.g. What is the issue, when did it start, and what have you already tried?";
}

function roomsForIssue(category, issueType, propertyType) {
  const ALL = ROOMS;
  const map = {
    plumbing: {
      leak: ["kitchen", "bathroom", "loft", "outside", "other"],
      toilet: ["bathroom", "other"],
      tap: ["kitchen", "bathroom", "outside", "other"],
      radiator: ["kitchen", "bathroom", "bedroom", "hallway", "living room", "loft", "other"]
    },
    boiler: {
      no_hot_water: ["kitchen", "hallway", "loft", "outside", "other"],
      low_pressure: ["kitchen", "hallway", "loft", "outside", "other"],
      fault_code: ["kitchen", "hallway", "loft", "outside", "other"],
      heating: ["kitchen", "hallway", "loft", "outside", "other"]
    },
    electrical: {
      socket: ["kitchen", "bathroom", "bedroom", "hallway", "living room", "loft", "outside", "other"],
      light: ALL,
      wiring: ALL,
      fuse_board: ["kitchen", "hallway", "loft", "outside", "other"]
    },
    roofing: {
      general: ["loft", "outside", "roof", "other"]
    },
    appliance: {
      washing_machine: ["kitchen", "bathroom", "other"],
      tumble_dryer: ["kitchen", "bathroom", "other"],
      dishwasher: ["kitchen", "other"],
      fridge_freezer: ["kitchen", "other"],
      oven: ["kitchen", "other"]
    },
  };
  let rooms = (map[category] && map[category][issueType]) || ALL;

  // Property-type adjustments: flats and bungalows usually have no loft access for the homeowner.
  // For roofing in a flat, also drop "roof" since access is the freeholder's, not the leaseholder's.
  if (propertyType === "flat") {
    rooms = rooms.filter(r => r !== "loft");
    if (category === "roofing") rooms = rooms.filter(r => r !== "roof");
  }
  if (propertyType === "bungalow") {
    rooms = rooms.filter(r => r !== "loft");
  }

  return rooms;
}
const URGENCIES = ["emergency today","urgent 48h","this week","just getting quotes"];

// Top UK boiler manufacturers, ordered roughly by market share. Free text fallback for anything else.
const BOILER_BRANDS = [
  "Worcester Bosch", "Vaillant", "Baxi", "Ideal", "Glow-worm",
  "Vokera", "Potterton", "Alpha", "Main", "Viessmann",
  "Ferroli", "ATAG", "Intergas", "Halstead", "Biasi"
];

// ============================================================================
// RULES PACK
// ============================================================================
const RULES = {
  disclaimers: {
    range: "Indicative only, based on typical UK jobs. Not a quote. Final price depends on inspection, parts, access, and regional rates.",
    safety_urgent: "This has been flagged as a high-priority safety concern. We recommend this is treated urgently to prevent further damage or risk.",
    insufficient_data: "Not enough information yet for a reliable range."
  },
  // Trust nudges: subtle, non-scary, evidence-based. Shown in a closed accordion on brief screen.
  // Universal checklist (max 5 items).
  // One-line category-specific tip, shown in the Hire confidently accordion.

  // Each safety trigger has a type that maps to an emergency contact.
  // Homeowner can continue through the flow, but the urgent panel shows the right emergency number.
  safety_triggers: {
    gas: {
      keywords: ["gas smell", "smell of gas", "smell gas", "gassy smell"],
      questionMatch: (answers) => answers.app_gas_smell_oven === "yes", // gas smell from oven/cooker question
      label: "Suspected gas leak",
      emergency: {
        service: "National Gas Emergency Service",
        number: "0800 111 999",
        note: "Free, 24/7. Also: open windows, don't switch anything electrical on or off, leave the property if the smell is strong."
      }
    },
    electrical: {
      keywords: ["sparks", "sparking", "burning smell", "smoke", "scorch", "got a shock", "shocked me", "electric shock"],
      questionMatch: (answers) =>
        answers.socket_issue === "sparking" ||
        answers.socket_issue === "burn mark" ||
        answers.burning_smell_or_heat === "yes" ||
        answers.buzz_smell_heat === "yes" ||
        answers.burning_smell_or_heat_w === "yes" ||
        answers.fb_burning_smell === "yes",
      label: "Electrical emergency",
      emergency: {
        service: "Power network emergency line",
        number: "105",
        note: "Free national number that routes to your local electricity network. Also: isolate the affected circuit at the fuse board if safe, don't touch damaged fittings."
      }
    },
    flooding: {
      keywords: ["flooding", "flooded", "water pouring", "ceiling collapsed", "pouring through ceiling"],
      questionMatch: (answers) =>
        answers.water_overflowing === "yes" ||
        answers.water_entering_internally_now === "yes",
      label: "Active flooding",
      emergency: {
        service: "If life is at risk, call 999",
        number: "999",
        note: "Turn off the water at the stopcock (usually under the kitchen sink). Turn off electrics at the fuse board if water is near wiring. For ongoing containment, a plumber can assess."
      }
    },
    roof_unsafe: {
      keywords: ["climbed on roof", "standing on roof", "fell from roof", "on the roof now"],
      questionMatch: (answers) => false,
      label: "Unsafe roof access",
      emergency: {
        service: "If injured, call 999",
        number: "999",
        note: "Don't attempt roof access without proper equipment and training. A roofer with a ladder and harness can assess from inside the loft and outside at ground level first."
      }
    },
    boiler_leak: {
      keywords: ["boiler leaking", "boiler dripping", "water under boiler"],
      questionMatch: (answers) => answers.leak_under_boiler === "yes" || answers.boiler_leak_signs === "yes",
      label: "Boiler with visible leak",
      emergency: {
        service: "National Gas Emergency Service",
        number: "0800 111 999",
        note: "A leaking boiler can indicate a gas issue. Turn the boiler off at the isolator, don't use gas appliances until assessed by a Gas Safe engineer."
      }
    }
  },
  safety_keywords: ["gas smell","smell of gas","sparks","sparking","burning smell","smoke","scorch","flooding","flooded","water pouring","ceiling collapsed","got a shock","shocked me","climbed on roof","standing on roof"],
  categories: {
    plumbing: { label: "Plumbing", subtitle: "leaks, taps, toilets", icon: Droplet, hue: "#3B82B8",
      photo_chips: ["Wide shot", "Close-up of source", "Stopcock or valve"],
      issue_types: {
        leak: { label: "Leak",
          photo_chips: ["Wide shot", "Close-up of leak", "Stopcock or valve"],
          questions: [
            { id: "leak_active_now", label: "Is the leak active right now?", options: ["yes","no","only sometimes"] },
            { id: "leak_source", label: "Where is it coming from?", options: ["pipe","joint","ceiling","under sink","unknown"], hint: "A 'joint' is where two pipes meet, usually a fitting with a nut around it. If you're not sure, pick unknown." },
            { id: "water_type", label: "Clean water or waste water?", options: ["clean","waste","unknown"], hint: "Clean = supply (tap-feeds). Waste = drains (sinks, toilets, dishwashers). Waste leaks usually smell." },
            { id: "visible_damage", label: "Any damage already visible?", options: ["none","staining","swollen units","damaged ceiling","flooring affected"] },
            { id: "duration", label: "How long has it been happening?", options: ["today","few days","over a week","unknown"] },
            { id: "can_isolate", label: "Can the water be isolated?", options: ["yes","no","unsure"], hint: "Most homes have a stopcock under the kitchen sink that turns off the whole house. Isolation valves on individual fittings look like small slotted screws." },
            { id: "near_electrics", label: "Is it near electrics?", options: ["yes","no","unsure"], safety: true, hint: "Means within roughly half a metre of a socket, light, or appliance, including water dripping into them from above." }
          ],
          next_photos: ["close-up of trap and waste pipe joints","photo of dishwasher/appliance hose connections (waste + inlet)","isolator valves and stopcock if visible","wider view showing damage to cabinet base or floor","close-up with a torch on the wet area"],
          bands: { budget:[80,160,"easily accessible joint, no hidden damage"], typical:[160,350,"leak located and fixed, minor parts"], worst:[350,900,"tracing required, hidden pipework, damage"] },
          price_driver: "Range depends mainly on whether it's a loose hose or joint vs a hidden leak behind units."
        },
        toilet: { label: "Toilet",
          photo_chips: ["Full toilet", "Inside cistern", "Base & feed pipe"],
          questions: [
            { id: "toilet_issue", label: "What's wrong with the toilet?", options: ["blocked","constantly running","not flushing","leaking","loose toilet"] },
            { id: "water_overflowing", label: "Is water overflowing?", options: ["yes","no","not sure"], safety: true },
            { id: "leak_location", label: "Where is the water coming from?", options: ["base","cistern","pipe","n/a","unknown"] },
            { id: "single_toilet", label: "Only toilet in the property?", options: ["yes","no"] },
            { id: "recurrence", label: "Has this happened before?", options: ["yes","no"] },
            { id: "recent_parts", label: "Has anyone replaced parts on this toilet recently?", options: ["yes","no","unsure"] }
          ],
          next_photos: ["full toilet","inside the cistern","base of the toilet","close-up of valve and feed pipe"],
          bands: { budget:[70,140,"simple unblock or minor cistern part"], typical:[140,280,"valve replacement, seal work"], worst:[280,650,"pan refit or replacement, concealed cistern"] },
          price_driver: "Range depends on whether it's a cistern part swap vs lifting and re-seating the pan."
        },
        tap: { label: "Tap",
          photo_chips: ["Full tap", "Tap base close-up", "Under-sink pipework"],
          questions: [
            { id: "tap_issue", label: "What's wrong with the tap?", options: ["dripping","loose","low pressure","no water","leaking under sink"] },
            { id: "tap_side", label: "Hot, cold, or both?", options: ["hot","cold","both"] },
            { id: "isolators_visible", label: "Can you see small shut-off valves on the pipes under the sink?", options: ["yes","no","unsure"], hint: "Small valves on the supply pipes under the sink, with a slotted screw you can turn with a flathead screwdriver." },
            { id: "tap_type", label: "Monobloc mixer or separate taps?", options: ["mixer","separate","unsure"], hint: "Monobloc = one single tap with one spout (often with a lever). Separate = two taps, hot and cold." },
            { id: "leak_position", label: "Leak above sink, below, or both?", options: ["above","below","both","n/a"] }
          ],
          next_photos: ["full tap","close-up of the tap base","under-sink pipework","any brand or model marking"],
          bands: { budget:[60,140,"washer or cartridge replacement"], typical:[140,260,"tap replacement, working isolators"], worst:[260,550,"seized fittings, pipework alteration"] },
          price_driver: "Range depends on whether existing isolators work and whether old fittings come off cleanly."
        },
        radiator: { label: "Radiator",
          photo_chips: ["Full radiator", "Both valves", "Pressure gauge"],
          questions: [
            { id: "rad_issue", label: "What's wrong with the radiator?", options: ["leaking","cold spots","not heating","valve issue"] },
            { id: "rad_count", label: "One radiator or several?", options: ["one","several"] },
            { id: "bled", label: "Has bleeding been tried?", options: ["yes","no"], hint: "Bleeding means using a small key on the top corner of the radiator to release trapped air. Useful if the top stays cold but the bottom is hot." },
            { id: "leak_origin", label: "Leak from valve, body, or pipe joint?", options: ["valve","body","joint","n/a","unknown"] },
            { id: "boiler_pressure_low", label: "Is boiler pressure also low?", options: ["yes","no","unsure"], hint: "Most boilers have a small dial, normal is around 1.0 to 1.5 bar when the heating is off." },
          ],
          next_photos: ["full radiator","both valves","leak point close-up","boiler pressure gauge if relevant"],
          bands: { budget:[70,150,"bleed and balance, minor adjustment"], typical:[150,320,"valve replacement, system top-up"], worst:[320,750,"radiator replacement, system flush"] },
          price_driver: "Range depends on whether it's a quick bleed/valve fix vs replacing the radiator and flushing the system."
        }
      }
    },
    boiler: { label: "Boiler Repair", subtitle: "no heat, low pressure, codes", icon: Flame, hue: "#DC2626",
      photo_chips: ["Boiler front", "Display screen", "Model label"],
      issue_types: {
        gas_smell: { label: "Smell of gas",
          emergency: "gas",
          photo_chips: ["Boiler front", "Visible damage", "Pipework if safe"],
          questions: [
            { id: "gas_called", label: "Have you called the National Gas Emergency line yet?", options: ["yes","no, calling now","not yet"], safety: true,
              hint: "Free 24/7: 0800 111 999. Call them first. They send an engineer immediately to make the property safe at no cost to you. They are different from a Gas Safe heating engineer who would later repair or replace the appliance."
            },
            { id: "gas_left_property", label: "Have you left the property?", options: ["yes","no, smell is mild"], safety: true,
              hint: "If the smell is strong, leave immediately. Don't switch any electrical items on or off, don't smoke, and don't use phones or doorbells inside. Call from outside or from a neighbour's."
            },
            { id: "gas_smell_source", label: "Where does the smell seem to come from?", options: ["near the boiler","near a gas appliance","outside the property","whole house","not sure"] },
            { id: "gas_recent_work", label: "Any recent work on gas appliances?", options: ["yes","no","not sure"] }
          ],
          next_photos: ["boiler front from a safe distance","make/model label if safe to read","any visible pipework or fittings near the smell","outside meter location if known"],
          bands: null
        },
        no_hot_water: { label: "No hot water",
          photo_chips: ["Boiler front", "Display screen", "Model label"],
          questions: [
            { id: "heating_working", label: "Is heating working?", options: ["yes","no"] },
            { id: "hw_state", label: "Hot water gone or intermittent?", options: ["gone","intermittent"] },
            { id: "fault_code_shown", label: "Fault code on the display?", options: ["yes","no"],
              followups: {
                yes: [
                  { id: "fault_code_value", type: "text", label: "What code?", placeholder: "e.g. F22, E1", maxLength: 12, required: true }
                ]
              }
            },
            { id: "pressure_low", label: "Is pressure low?", options: ["yes","no","unsure"], hint: "Small dial on the boiler. Below 1.0 bar is low." },
            { id: "boiler_brand", label: "Boiler make?", options: ['Worcester Bosch', 'Vaillant', 'Baxi', 'Ideal', 'Glow-worm', 'Potterton', 'other', 'not sure'],
              followups: { "Worcester Bosch": [{ id: "boiler_model", freeText: true, label: "Model?", placeholder: "e.g. Greenstar 30i, ecoTEC Plus 832" }], "Vaillant": [{ id: "boiler_model", freeText: true, label: "Model?", placeholder: "e.g. Greenstar 30i, ecoTEC Plus 832" }], "Baxi": [{ id: "boiler_model", freeText: true, label: "Model?", placeholder: "e.g. Greenstar 30i, ecoTEC Plus 832" }], "Ideal": [{ id: "boiler_model", freeText: true, label: "Model?", placeholder: "e.g. Greenstar 30i, ecoTEC Plus 832" }], "Glow-worm": [{ id: "boiler_model", freeText: true, label: "Model?", placeholder: "e.g. Greenstar 30i, ecoTEC Plus 832" }], "Potterton": [{ id: "boiler_model", freeText: true, label: "Model?", placeholder: "e.g. Greenstar 30i, ecoTEC Plus 832" }], "other": [{ id: "boiler_model", freeText: true, label: "Model (optional)?", placeholder: "e.g. Greenstar 30i, ecoTEC Plus 832" }], "not sure": [{ id: "boiler_model", freeText: true, label: "Model (optional)?", placeholder: "e.g. Greenstar 30i, ecoTEC Plus 832" }] }
            }
          ],
          next_photos: ["full boiler front","control panel display","pressure gauge","make/model label","any visible leak"],
          bands: { budget:[90,180,"reset, repressurise, in-warranty part"], typical:[180,450,"diverter valve, thermistor + labour"], worst:[450,1200,"PCB, heat exchanger, major part"] },
          price_driver: "Range depends on which part has failed, small sensors are cheap, PCB or heat exchanger jumps the price."
        },
        low_pressure: { label: "Low pressure",
          photo_chips: ["Pressure gauge", "Filling loop", "Any pipework leaks"],
          questions: [
            { id: "pressure_reading", label: "Current pressure reading?", options: ["below 0.5","0.5 to 0.9","1.0 to 1.5","above 1.5","unsure"] },
            { id: "topped_up_before", label: "Topped it up before?", options: ["yes","no"] },
            { id: "drops_again", label: "Drops again after topping up?", options: ["yes","no","not tried"] },
            { id: "boiler_leak_signs", label: "Any leak signs around the boiler?", options: ["yes","no"], safety: true },
            { id: "boiler_brand", label: "Boiler make?", options: ['Worcester Bosch', 'Vaillant', 'Baxi', 'Ideal', 'Glow-worm', 'Potterton', 'other', 'not sure'],
              followups: { "Worcester Bosch": [{ id: "boiler_model", freeText: true, label: "Model?", placeholder: "e.g. Greenstar 30i, ecoTEC Plus 832" }], "Vaillant": [{ id: "boiler_model", freeText: true, label: "Model?", placeholder: "e.g. Greenstar 30i, ecoTEC Plus 832" }], "Baxi": [{ id: "boiler_model", freeText: true, label: "Model?", placeholder: "e.g. Greenstar 30i, ecoTEC Plus 832" }], "Ideal": [{ id: "boiler_model", freeText: true, label: "Model?", placeholder: "e.g. Greenstar 30i, ecoTEC Plus 832" }], "Glow-worm": [{ id: "boiler_model", freeText: true, label: "Model?", placeholder: "e.g. Greenstar 30i, ecoTEC Plus 832" }], "Potterton": [{ id: "boiler_model", freeText: true, label: "Model?", placeholder: "e.g. Greenstar 30i, ecoTEC Plus 832" }], "other": [{ id: "boiler_model", freeText: true, label: "Model (optional)?", placeholder: "e.g. Greenstar 30i, ecoTEC Plus 832" }], "not sure": [{ id: "boiler_model", freeText: true, label: "Model (optional)?", placeholder: "e.g. Greenstar 30i, ecoTEC Plus 832" }] }
            }
          ],
          next_photos: ["pressure gauge","filling loop","boiler display","any leak points on nearby pipework"],
          bands: { budget:[80,160,"repressurise, check filling loop"], typical:[160,400,"minor leak fix, expansion vessel"], worst:[400,950,"expansion vessel/PRV, multiple leaks"] },
          price_driver: "Range depends on whether it's a quick refill vs locating a leak in the system or replacing the expansion vessel."
        },
        fault_code: { label: "Fault code",
          photo_chips: ["Display with code", "Boiler front", "Model label"],
          questions: [
            { id: "fault_code_entered", label: "Fault code on the display?", options: ["yes","no","can't see"],
              followups: {
                yes: [
                  { id: "fault_code_value", type: "text", label: "Enter the code", placeholder: "e.g. F22, E1, A 02", maxLength: 12, required: true }
                ]
              }
            },
            { id: "boiler_brand", label: "Boiler make?", options: ['Worcester Bosch', 'Vaillant', 'Baxi', 'Ideal', 'Glow-worm', 'Potterton', 'other', 'not sure'],
              followups: { "Worcester Bosch": [{ id: "boiler_model", freeText: true, label: "Model?", placeholder: "e.g. Greenstar 30i, ecoTEC Plus 832" }], "Vaillant": [{ id: "boiler_model", freeText: true, label: "Model?", placeholder: "e.g. Greenstar 30i, ecoTEC Plus 832" }], "Baxi": [{ id: "boiler_model", freeText: true, label: "Model?", placeholder: "e.g. Greenstar 30i, ecoTEC Plus 832" }], "Ideal": [{ id: "boiler_model", freeText: true, label: "Model?", placeholder: "e.g. Greenstar 30i, ecoTEC Plus 832" }], "Glow-worm": [{ id: "boiler_model", freeText: true, label: "Model?", placeholder: "e.g. Greenstar 30i, ecoTEC Plus 832" }], "Potterton": [{ id: "boiler_model", freeText: true, label: "Model?", placeholder: "e.g. Greenstar 30i, ecoTEC Plus 832" }], "other": [{ id: "boiler_model", freeText: true, label: "Model (optional)?", placeholder: "e.g. Greenstar 30i, ecoTEC Plus 832" }], "not sure": [{ id: "boiler_model", freeText: true, label: "Model (optional)?", placeholder: "e.g. Greenstar 30i, ecoTEC Plus 832" }] }
            },
            { id: "heating_hw_state", label: "Heating off, hot water off, or both?", options: ["heating off","hot water off","both"] },
            { id: "reset_tried", label: "Reset tried?", options: ["yes","no"] },
            { id: "unusual_noise", label: "Any unusual noise?", options: ["yes","no"],
              followups: {
                yes: [
                  { id: "noise_type", type: "pills", label: "What kind of noise?", options: ["banging","clanging","popping","gurgling","whistling","humming","not sure"] }
                ]
              }
            }
          ],
          next_photos: ["display with code visible","full boiler front","make/model label","pressure gauge"],
          bands: { budget:[90,180,"reset and minor intervention"], typical:[180,500,"common sensor/valve replacement"], worst:[500,1400,"major component replacement"] },
          price_driver: "Range depends entirely on which component the code points to, sensors are cheap, PCBs are not."
        },
        heating: { label: "Heating",
          photo_chips: ["Boiler front", "Pressure gauge", "Coldest radiator"],
          questions: [
            { id: "heating_problem", label: "What's wrong with the heating?", options: ["nothing comes on","comes on but not warm","some rooms cold","keeps cutting out","strange noises"] },
            { id: "hw_working", label: "Is hot water working?", options: ["yes","no"] },
            { id: "all_rads_cold", label: "All radiators cold, or just some?", options: ["all","some","just one"] },
            { id: "fault_code_heating", label: "Any fault code?", options: ["yes","no"],
              followups: {
                yes: [
                  { id: "fault_code_value", type: "text", label: "What code?", placeholder: "e.g. F22, E1", maxLength: 12, required: true }
                ]
              }
            },
            { id: "boiler_brand", label: "Boiler make?", options: ['Worcester Bosch', 'Vaillant', 'Baxi', 'Ideal', 'Glow-worm', 'Potterton', 'other', 'not sure'],
              followups: { "Worcester Bosch": [{ id: "boiler_model", freeText: true, label: "Model?", placeholder: "e.g. Greenstar 30i, ecoTEC Plus 832" }], "Vaillant": [{ id: "boiler_model", freeText: true, label: "Model?", placeholder: "e.g. Greenstar 30i, ecoTEC Plus 832" }], "Baxi": [{ id: "boiler_model", freeText: true, label: "Model?", placeholder: "e.g. Greenstar 30i, ecoTEC Plus 832" }], "Ideal": [{ id: "boiler_model", freeText: true, label: "Model?", placeholder: "e.g. Greenstar 30i, ecoTEC Plus 832" }], "Glow-worm": [{ id: "boiler_model", freeText: true, label: "Model?", placeholder: "e.g. Greenstar 30i, ecoTEC Plus 832" }], "Potterton": [{ id: "boiler_model", freeText: true, label: "Model?", placeholder: "e.g. Greenstar 30i, ecoTEC Plus 832" }], "other": [{ id: "boiler_model", freeText: true, label: "Model (optional)?", placeholder: "e.g. Greenstar 30i, ecoTEC Plus 832" }], "not sure": [{ id: "boiler_model", freeText: true, label: "Model (optional)?", placeholder: "e.g. Greenstar 30i, ecoTEC Plus 832" }] }
            }
          ],
          next_photos: ["full boiler front with display","pressure gauge close-up","make/model label","photo of room thermostat","coldest radiator with valves visible"],
          bands: { budget:[90,200,"thermostat reset, repressurise, minor adjustment"], typical:[200,500,"diverter valve, pump or sensor replacement"], worst:[500,1400,"PCB, pump, or major component replacement"] },
          price_driver: "Range depends on whether it's a controls/thermostat issue vs a failed pump or major boiler component."
        }
      }
    },
    boiler_install: { label: "New Boiler", subtitle: "replacement, upgrade, new install", icon: Flame, hue: "#B91C1C",
      photo_chips: ["Boiler front", "Model label", "Flue exit outside", "Pipework"],
      issue_types: {
        install: { label: "New boiler or replacement",
          photo_chips: ["Boiler front", "Model label", "Flue exit outside", "Surrounding pipework", "Hot water cylinder if present"],
          questions: [
            { id: "bi_bedrooms", label: "How many bedrooms?", options: ["1","2","3","4","5+"] },
            { id: "bi_bathrooms", label: "How many bathrooms?", options: ["1","2","3","4+"] },
            { id: "bi_current_type", label: "What type of boiler do you have now?", options: ["combi","system","regular (heat only)","back boiler","no boiler","not sure"],
              hint: "Combi: heats water on demand, no hot water tank. System or regular: usually has a hot water cylinder in a cupboard."
            },
            { id: "bi_cylinder", label: "Hot water cylinder or tank in an airing cupboard?", options: ["yes","no","not sure"],
              hint: "Usually a large copper or white cylinder in a cupboard, often near the bathroom."
            },
            { id: "bi_floor", label: "What floor is the boiler on?", options: ["ground","first floor","second floor","loft","basement","not sure"] },
            { id: "bi_same_location", label: "New boiler in the same spot?", options: ["yes","no","not sure"],
              followups: {
                no: [
                  { id: "bi_new_location", freeText: true, label: "Where would you like it?", placeholder: "e.g. kitchen, utility room, garage" }
                ]
              }
            },
            { id: "bi_radiators", label: "Roughly how many radiators?", options: ["1-5","6-10","11-15","16+","not sure"] },
            { id: "boiler_brand", label: "Current boiler make?", options: ["Worcester Bosch","Vaillant","Baxi","Ideal","Glow-worm","Potterton","other","not sure"],
              followups: { "Worcester Bosch": [{ id: "boiler_model", freeText: true, label: "Model (optional)?", placeholder: "e.g. Greenstar 30i, ecoTEC Plus 832" }], "Vaillant": [{ id: "boiler_model", freeText: true, label: "Model (optional)?", placeholder: "e.g. Greenstar 30i, ecoTEC Plus 832" }], "Baxi": [{ id: "boiler_model", freeText: true, label: "Model (optional)?", placeholder: "e.g. Greenstar 30i, ecoTEC Plus 832" }], "Ideal": [{ id: "boiler_model", freeText: true, label: "Model (optional)?", placeholder: "e.g. Greenstar 30i, ecoTEC Plus 832" }], "Glow-worm": [{ id: "boiler_model", freeText: true, label: "Model (optional)?", placeholder: "e.g. Greenstar 30i, ecoTEC Plus 832" }], "Potterton": [{ id: "boiler_model", freeText: true, label: "Model (optional)?", placeholder: "e.g. Greenstar 30i, ecoTEC Plus 832" }], "other": [{ id: "boiler_model", freeText: true, label: "Model (optional)?", placeholder: "e.g. Greenstar 30i, ecoTEC Plus 832" }], "not sure": [{ id: "boiler_model", freeText: true, label: "Model (optional)?", placeholder: "e.g. Greenstar 30i, ecoTEC Plus 832" }] }
            }
          ],
          next_photos: [],
          bands: null,
          price_driver: "Install cost depends on boiler type, location changes, system conversion, flue route, and whether pipework or radiators need upgrading."
        }
      }
    },
    electrical: { label: "Electrical", subtitle: "sockets, lights, fuse board", icon: Zap, hue: "#D97706",
      photo_chips: ["Full wall area", "Close-up", "Consumer unit"],
      issue_types: {
        socket: { label: "Socket",
          photo_chips: ["Full wall area", "Socket close-up", "Consumer unit"],
          questions: [
            { id: "socket_issue", label: "What's wrong with the socket?", options: ["not working","intermittent","burn mark","loose","sparking","tripping power"], safety: true },
            { id: "burning_smell_or_heat", label: "Any burning smell or heat?", options: ["yes","no"], safety: true },
            { id: "cu_trips", label: "Does the fuse board trip?", options: ["yes","no","unsure"], hint: "The fuse board (consumer unit) is usually near the front door or in a cupboard. 'Tripping' means a switch flips down on its own when the socket is used." },
            { id: "socket_count", label: "One socket or several affected?", options: ["one","several"] },
            { id: "recent_plug_in", label: "Anything recently plugged in?", options: ["yes","no"], hint: "A new appliance, charger, or extension lead, anything plugged in for the first time in the past few days." },
            { id: "nearby_power_on", label: "Power still on to nearby sockets?", options: ["yes","no","unsure"] }
          ],
          next_photos: ["full wall area","close-up of the socket","any burn or discolouration","consumer unit if it is tripping"],
          bands: { budget:[80,150,"single socket replacement, healthy circuit"], typical:[150,320,"socket + minor circuit work"], worst:[320,800,"circuit fault trace, possible rewire"] },
          price_driver: "Range depends on whether it's a single faulty socket vs a fault on the circuit needing tracing."
        },
        light: { label: "Light",
          photo_chips: ["Fitting from below", "Switch close-up", "Consumer unit"],
          questions: [
            { id: "light_issue", label: "What's wrong with the light?", options: ["not working","flickering","fitting loose","switch issue","trips electrics"] },
            { id: "bulb_changed", label: "Bulb already changed?", options: ["yes","no"] },
            { id: "light_count", label: "One light or multiple?", options: ["one","multiple"] },
            { id: "buzz_smell_heat", label: "Any buzzing, smell, or heat?", options: ["yes","no"], safety: true },
            { id: "switch_ok", label: "Is the switch working normally?", options: ["yes","no","unsure"] },
            { id: "circuit_trips", label: "Does the circuit trip?", options: ["yes","no"] }
          ],
          next_photos: ["fitting from below","switch close-up","ceiling around the fitting","consumer unit if tripping"],
          bands: { budget:[70,140,"fitting swap, easy access"], typical:[140,300,"fitting + switch work"], worst:[300,700,"circuit fault, high ceiling access"] },
          price_driver: "Range depends on access to the fitting and whether the circuit needs investigation."
        },
        wiring: { label: "Wiring",
          photo_chips: ["Affected area", "Visible cabling", "Consumer unit"],
          questions: [
            { id: "wiring_issue", label: "What's the issue?", options: ["adding new circuit","exposed/damaged cable","old wiring concern","extension/rewire","other"], safety: true },
            { id: "wiring_age", label: "Age of wiring (if known)?", options: ["under 10 years","10 to 25 years","over 25 years","unknown"], hint: "If your sockets are round-pin or your fuse box has ceramic fuses with wire, the wiring is likely 30+ years old and may need replacement." },
            { id: "rooms_affected", label: "How many rooms involved?", options: ["one","two or three","whole property"] },
            { id: "burning_smell_or_heat_w", label: "Any burning smell or warm cables?", options: ["yes","no"], safety: true },
            { id: "occupied_during", label: "Property occupied during work?", options: ["yes","no","partial"] },
          ],
          next_photos: ["wider shot of the area","close-up of any damaged or exposed cable","consumer unit door open if safe","existing socket or switch nearby"],
          bands: { budget:[120,300,"single circuit add or minor remedial work"], typical:[300,1200,"part rewire, additional circuits, certification"], worst:[1200,6000,"full rewire, multiple rooms, certification, plastering"] },
          price_driver: "Range depends mainly on the number of circuits, accessibility (suspended floors vs solid concrete), and whether plastering is needed afterwards."
        },
        fuse_board: { label: "Fuse board",
          photo_chips: ["Consumer unit door open", "Close-up of switches", "Main switch / meter"],
          questions: [
            { id: "fb_issue", label: "What's the issue?", options: ["replacement / upgrade","trips repeatedly","old style (no RCD)","damaged / burnt","adding circuit"], safety: true },
            { id: "fb_trips_when", label: "If it trips, when does it happen?", options: ["randomly","when using a specific appliance","when it rains","never","not applicable"] },
            { id: "fb_type", label: "What type of fuse board do you have?", options: ["modern with switches (RCBO/RCD)","older with switches (no RCD)","ceramic fuses with wire","unsure"], hint: "Modern boards have small switches that flip. Older boards have ceramic holders with fuse wire, these are 30+ years old and usually need replacing." },
            { id: "fb_burning_smell", label: "Any burning smell or visible damage?", options: ["yes","no"], safety: true },
            { id: "fb_circuits", label: "Roughly how many circuits?", options: ["under 6","6 to 10","over 10","unsure"] },
          ],
          next_photos: ["consumer unit door open showing all switches","close-up of any tripped or burnt switches","main switch and meter together","label on the side of the unit if visible"],
          bands: { budget:[150,350,"investigation and reset, minor repair"], typical:[450,800,"full consumer unit replacement, standard install"], worst:[800,2000,"replacement plus remedial cabling, EICR, certification"] },
          price_driver: "Range depends on whether it's a fault investigation vs full replacement, and whether the existing cabling passes inspection."
        }
      }
    },
    roofing: { label: "Roofing", subtitle: "tiles, leaks, gutters", icon: HomeIcon, hue: "#0F766E",
      photo_chips: ["Roof from ground", "Inside ceiling", "Gutter or flashing"],
      issue_types: {
        general: { label: "Roof issue",
          questions: [
            { id: "roof_issue", label: "Main issue?", options: ["missing tiles","leak","damp ceiling","gutter overflow","flashing issue","flat roof pooling"] },
            { id: "water_entering_internally_now", label: "Water entering internally now?", options: ["yes","no"], safety: true },
            { id: "roof_height", label: "Single-storey or upper roof?", options: ["single","upper","unsure"] },
            { id: "heavy_rain_only", label: "After heavy rain only?", options: ["yes","no","unsure"] },
            { id: "loft_access", label: "Loft access available?", options: ["yes","no"] },
            { id: "previous_repair", label: "Any previous repair?", options: ["yes","no"] },
            { id: "visible_from_ground", label: "Can it be seen from the ground?", options: ["yes","no"] }
          ],
          next_photos: ["whole roof from ground (do not climb up)","affected internal ceiling","gutter/fascia/flashing","loft area if safe","wide exterior elevation"],
          bands: { budget:[120,280,"single tile or small flashing repair"], typical:[280,700,"section repair, minor lead work"], worst:[700,2500,"scaffold required, larger repair"] },
          price_driver: "Range depends almost entirely on access, ladder reach vs scaffold or tower hire often costs more than the repair itself."
        }
      }
    },
    appliance: { label: "Appliance", subtitle: "washing machine, fridge, oven", icon: Refrigerator, hue: "#6366F1",
      photo_chips: ["Appliance front", "Model label/sticker", "The fault"],
      issue_types: {
        washing_machine: { label: "Washing machine",
          photo_chips: ["Front of machine", "Model label (inside door rim)", "The fault or error"],
          questions: [
            { id: "app_fault", label: "What's happening?", options: ["won't start","won't drain","leaking","noisy","won't spin","error code","door won't open","other"],
              followups: {
                noisy: [
                  { id: "noise_type", type: "pills", label: "What kind of noise?", options: ["banging","clanging","grinding","rattling","humming","not sure"] }
                ]
              } },
            { id: "app_error_code", label: "Any error code on the display?", options: ["yes","no","no display"],
              hint: "Usually a letter and number like E1, F5, or a flashing light pattern. Check the display panel.",
              followups: {
                yes: [
                  { id: "app_error_value", label: "What code is showing?", options: [], freeText: true, placeholder: "e.g. E20, F05" }
                ]
              }
            },
            { id: "app_brand_known", label: "Do you know the brand?", options: ["yes","no"],
              hint: "Usually on the front panel or the door. Common UK brands include Bosch, Samsung, LG, Hotpoint, Beko, AEG, Miele, Indesit, and Whirlpool.",
              followups: {
                yes: [
                  { id: "app_brand", label: "Which brand?", options: ["Bosch","Samsung","LG","Hotpoint","Beko","AEG","Miele","Indesit","Whirlpool","other"] },
                  { id: "app_model", label: "Model number (if you can find it)?", options: [], freeText: true, placeholder: "e.g. WAT28371GB" }
                ]
              }
            },
            { id: "app_age", label: "Roughly how old is it?", options: ["under 2 years","2 to 5 years","5 to 10 years","over 10 years","unknown"],
              hint: "If under 2 years old it may still be under manufacturer warranty, worth checking before paying for a repair."
            },
            { id: "app_water_leak", label: "Any water on the floor?", options: ["yes","no"], safety: true }
          ],
          next_photos: ["front of machine showing any error code","model label sticker (inside door rim or back panel)","close-up of the leak or fault","wider shot showing plumbing connections"],
          bands: [150, 350, "Most washing machine repairs"],
          price_driver: "Whether the fault is mechanical (pump, belt, bearings) or electronic (control board) and whether parts are still manufactured for this model."
        },
        tumble_dryer: { label: "Tumble dryer",
          photo_chips: ["Front of dryer", "Model label", "The fault or error"],
          questions: [
            { id: "app_fault", label: "What's happening?", options: ["won't start","not heating","noisy","won't tumble","error code","burning smell","door issue","other"],
              followups: {
                noisy: [
                  { id: "noise_type", type: "pills", label: "What kind of noise?", options: ["banging","clanging","grinding","rattling","humming","not sure"] }
                ]
              } },
            { id: "app_error_code", label: "Any error code on the display?", options: ["yes","no","no display"],
              followups: {
                yes: [
                  { id: "app_error_value", label: "What code is showing?", options: [], freeText: true, placeholder: "e.g. E64, F18" }
                ]
              }
            },
            { id: "app_brand_known", label: "Do you know the brand?", options: ["yes","no"],
              hint: "Brand on the front panel. Model number sticker is usually inside the door rim or on the back.",
              followups: {
                yes: [
                  { id: "app_brand", label: "Which brand?", options: ["Bosch","Samsung","LG","Hotpoint","Beko","AEG","Miele","Indesit","Whirlpool","other"] },
                  { id: "app_model", label: "Model number?", options: [], freeText: true, placeholder: "e.g. WTR85V21GB" }
                ]
              }
            },
            { id: "app_age", label: "Roughly how old is it?", options: ["under 2 years","2 to 5 years","5 to 10 years","over 10 years","unknown"] },
            { id: "app_burning_smell", label: "Any burning smell?", options: ["yes","no"], safety: true }
          ],
          next_photos: ["front of dryer showing any error","model label sticker","lint filter area","vent hose if accessible"],
          bands: [120, 300, "Most tumble dryer repairs"],
          price_driver: "Heat pump dryers are more expensive to repair than vented or condenser types. Burning smells need urgent attention."
        },
        dishwasher: { label: "Dishwasher",
          photo_chips: ["Front of dishwasher", "Model label (inside door edge)", "The fault"],
          questions: [
            { id: "app_fault", label: "What's happening?", options: ["won't start","not cleaning","leaking","won't drain","noisy","error code","door issue","other"],
              followups: {
                noisy: [
                  { id: "noise_type", type: "pills", label: "What kind of noise?", options: ["banging","clanging","grinding","rattling","humming","not sure"] }
                ]
              } },
            { id: "app_error_code", label: "Any error code?", options: ["yes","no","no display"],
              followups: {
                yes: [
                  { id: "app_error_value", label: "What code is showing?", options: [], freeText: true, placeholder: "e.g. E24, E15" }
                ]
              }
            },
            { id: "app_brand_known", label: "Do you know the brand?", options: ["yes","no"],
              hint: "Brand on the front panel or top of the door. Model number sticker is usually on the inside edge of the door, visible when open.",
              followups: {
                yes: [
                  { id: "app_brand", label: "Which brand?", options: ["Bosch","Samsung","LG","Hotpoint","Beko","AEG","Miele","Indesit","Whirlpool","other"] },
                  { id: "app_model", label: "Model number?", options: [], freeText: true, placeholder: "e.g. SMS46MW19G" }
                ]
              }
            },
            { id: "app_age", label: "Roughly how old is it?", options: ["under 2 years","2 to 5 years","5 to 10 years","over 10 years","unknown"] },
            { id: "app_water_leak", label: "Any water on the floor?", options: ["yes","no"], safety: true }
          ],
          next_photos: ["front of dishwasher","model label (inside door edge)","close-up of the issue","under-sink plumbing if leaking"],
          bands: [130, 320, "Most dishwasher repairs"],
          price_driver: "Integrated dishwashers cost more to repair due to access. Leaks need prompt attention to avoid floor damage."
        },
        fridge_freezer: { label: "Fridge or freezer",
          photo_chips: ["Front of appliance", "Model label (inside wall)", "The fault"],
          questions: [
            { id: "app_fault", label: "What's happening?", options: ["not cooling","too cold / freezing food","noisy","leaking water","ice build-up","error code","light not working","other"],
              followups: {
                noisy: [
                  { id: "noise_type", type: "pills", label: "What kind of noise?", options: ["banging","clanging","grinding","rattling","humming","not sure"] }
                ]
              } },
            { id: "app_type", label: "What type?", options: ["fridge only","freezer only","fridge-freezer","American-style","integrated","unsure"] },
            { id: "app_error_code", label: "Any error code?", options: ["yes","no","no display"],
              followups: {
                yes: [
                  { id: "app_error_value", label: "What code is showing?", options: [], freeText: true, placeholder: "e.g. dH, PC Er" }
                ]
              }
            },
            { id: "app_brand_known", label: "Do you know the brand?", options: ["yes","no"],
              hint: "Brand on the front. Model number sticker is usually inside the fridge on the side wall or ceiling, or on the back of the unit behind the kick plate.",
              followups: {
                yes: [
                  { id: "app_brand", label: "Which brand?", options: ["Bosch","Samsung","LG","Hotpoint","Beko","AEG","Miele","Indesit","Whirlpool","Liebherr","other"] },
                  { id: "app_model", label: "Model number?", options: [], freeText: true, placeholder: "e.g. KGN36VWEAG" }
                ]
              }
            },
            { id: "app_age", label: "Roughly how old is it?", options: ["under 2 years","2 to 5 years","5 to 10 years","over 10 years","unknown"] },
          ],
          next_photos: ["front of appliance","model label (inside wall or back panel)","close-up of ice build-up or leak","thermostat or display if visible"],
          bands: [150, 400, "Most fridge/freezer repairs"],
          price_driver: "Compressor faults are expensive. American-style and integrated units cost more to service. Units over 10 years old may not be economic to repair."
        },
        oven: { label: "Oven or cooker",
          photo_chips: ["Front of oven", "Model label (inside door frame)", "The fault"],
          questions: [
            { id: "app_fault", label: "What's happening?", options: ["not heating","uneven heating","grill not working","fan not working","error code","door issue","hob issue","gas smell","other"] },
            { id: "app_fuel", label: "Gas, electric, or dual fuel?", options: ["gas","electric","dual fuel (gas hob, electric oven)","unsure"],
              hint: "Dual fuel means the hob runs on gas but the oven is electric. Common in the UK."
            },
            { id: "app_error_code", label: "Any error code?", options: ["yes","no","no display"],
              followups: {
                yes: [
                  { id: "app_error_value", label: "What code is showing?", options: [], freeText: true, placeholder: "e.g. E6, F1" }
                ]
              }
            },
            { id: "app_brand_known", label: "Do you know the brand?", options: ["yes","no"],
              hint: "Brand on the front panel or control knobs. Model number sticker is usually inside the door frame (open the oven door and look at the metal edge), or on the back panel.",
              followups: {
                yes: [
                  { id: "app_brand", label: "Which brand?", options: ["Bosch","Neff","Siemens","Hotpoint","Beko","AEG","Smeg","Rangemaster","Stoves","other"] },
                  { id: "app_model", label: "Model number?", options: [], freeText: true, placeholder: "e.g. HBS534BS0B" }
                ]
              }
            },
            { id: "app_age", label: "Roughly how old is it?", options: ["under 2 years","2 to 5 years","5 to 10 years","over 10 years","unknown"] },
            { id: "app_gas_smell_oven", label: "Any smell of gas?", options: ["yes","no"], safety: true }
          ],
          next_photos: ["front of oven/cooker","model label (inside door frame or back)","close-up of the fault","control panel if showing error"],
          bands: [100, 300, "Most oven/cooker repairs"],
          price_driver: "Gas ovens need a Gas Safe engineer. Range cookers and premium brands cost more. Element swaps on standard electric ovens are usually quick and affordable."
        }
      }
    }
  }
};

// ============================================================================
// HELPERS
// ============================================================================
function evaluateSafety(category, issueType, answers, freeText) {
  const issue = RULES.categories[category]?.issue_types[issueType];
  if (!issue) return { level: "none", reasons: [], cautions: [], triggeredTypes: [] };
  const reasons = [];
  const cautions = [];
  const triggeredTypes = new Set();
  let level = "none";
  const text = (freeText || "").toLowerCase();

  // Issue-type-level emergency flag: some issue types (like Smell of gas) ARE the emergency.
  // No free-text or answer matching needed, just selecting the issue type triggers it.
  if (issue.emergency) {
    triggeredTypes.add(issue.emergency);
    reasons.push(`Issue type selected: ${issue.label}`);
    level = "urgent";
  }

  // Structured trigger detection: match each safety trigger type against keywords + question answers
  const triggers = RULES.safety_triggers || {};
  for (const [type, trigger] of Object.entries(triggers)) {
    let triggered = false;
    for (const kw of trigger.keywords) {
      if (text.includes(kw)) {
        reasons.push(`Description mentions "${kw}"`);
        triggered = true;
      }
    }
    if (trigger.questionMatch && trigger.questionMatch(answers)) {
      triggered = true;
    }
    if (triggered) {
      triggeredTypes.add(type);
      level = "urgent";
    }
  }

  // Generic question-level safety flags (not tied to a specific emergency type)
  for (const q of issue.questions) {
    if (!q.safety) continue;
    const val = answers[q.id];
    if (val === "yes" || val === "sparking" || val === "burn mark") {
      reasons.push(`${q.label}: ${val}`);
      level = "urgent";
    }
  }

  // Caution-level (not urgent): tripping power, intermittent electrical, overflowing toilet
  if (answers.socket_issue === "tripping power" || answers.cu_trips === "yes" || answers.circuit_trips === "yes") {
    cautions.push("Stop using the affected circuit and isolate at the consumer unit if safe");
  }
  if (answers.water_overflowing === "yes" && !triggeredTypes.has("flooding")) {
    cautions.push("Turn off the water at the isolation valve or stopcock if you can reach it safely");
  }
  if (level === "none" && cautions.length > 0) level = "caution";

  return { level, reasons, cautions, triggeredTypes: Array.from(triggeredTypes) };
}

function hasMinData(category, issueType, answers, photos) {
  const issue = RULES.categories[category]?.issue_types[issueType];
  if (!issue) return false;
  const answered = Object.values(answers).filter(v => v && v.length).length;
  if (photos.length < 2) return false;
  if (answered < 4) return false;
  if (category === "boiler") {
    if (answered < 5) return false;
    const ok = answers.boiler_model_known === "yes" || answers.fault_code_entered === "yes" || answers.fault_code_shown === "yes" || !!answers.pressure_reading;
    if (!ok) return false;
  }
  if (category === "electrical" && answered < 5) return false;
  return true;
}

function getMissingForRange(category, issueType, answers, photos) {
  const missing = [];
  const answered = Object.values(answers).filter(v => v && v.length).length;
  const photoNeeded = 2 - photos.length;
  if (photoNeeded > 0) missing.push(`Add ${photoNeeded} more photo${photoNeeded === 1 ? "" : "s"}`);
  const minQs = (category === "boiler" || category === "electrical") ? 5 : 4;
  const qNeeded = minQs - answered;
  if (qNeeded > 0) missing.push(`Answer ${qNeeded} more question${qNeeded === 1 ? "" : "s"}`);
  if (category === "boiler") {
    const ok = answers.boiler_model_known === "yes" || answers.fault_code_entered === "yes" || answers.fault_code_shown === "yes" || !!answers.pressure_reading;
    if (!ok) missing.push("Add boiler model, fault code, or pressure reading");
  }
  return missing;
}

function buildSummary(category, issueType, answers, freeText) {
  const issue = RULES.categories[category]?.issue_types[issueType];
  const parts = [`a ${issue?.label?.toLowerCase()} issue`];
  if (answers.leak_source && answers.leak_source !== "unknown") parts.push(`reportedly from the ${answers.leak_source}`);
  if (answers.toilet_issue) parts.push(`described as ${answers.toilet_issue}`);
  if (answers.tap_issue) parts.push(`tap ${answers.tap_issue}`);
  if (answers.rad_issue) parts.push(`radiator ${answers.rad_issue}`);
  if (answers.socket_issue) parts.push(`socket ${answers.socket_issue}`);
  if (answers.light_issue) parts.push(`light ${answers.light_issue}`);
  if (answers.fault_code_entered === "yes") parts.push(`with a fault code noted`);
  if (answers.lock_issue) parts.push(`${answers.lock_issue}`);
  if (answers.roof_issue) parts.push(`${answers.roof_issue}`);
  if (answers.duration && answers.duration !== "unknown") parts.push(`ongoing for ${answers.duration}`);
  let s = `The homeowner reports ${parts.join(", ")}.`;
  if (freeText && freeText.trim()) s += ` They add: "${freeText.trim()}"`;
  return s;
}

// Detect appliance pattern from free text. Safe pattern observation, not diagnosis
function detectPattern(category, issueType, answers, freeText) {
  const text = (freeText || "").toLowerCase();
  if (category !== "plumbing" || issueType !== "leak") return null;
  if (answers.leak_active_now !== "only sometimes") return null;

  const appliances = [
    { keywords: ["dishwasher"], name: "dishwasher" },
    { keywords: ["washing machine", "washer"], name: "washing machine" },
    { keywords: ["shower"], name: "shower" },
    { keywords: ["bath", "bathtub"], name: "bath" },
    { keywords: ["fridge", "ice maker", "icemaker"], name: "fridge / ice maker" }
  ];
  for (const a of appliances) {
    if (a.keywords.some(k => text.includes(k))) return a.name;
  }
  return null;
}

function buildObservations(category, issueType, answers, freeText) {
  const obs = [];
  const pattern = detectPattern(category, issueType, answers, freeText);
  if (pattern) {
    obs.push(`Pattern: appears linked to ${pattern} use (intermittent).`);
  }
  if (answers.visible_damage && answers.visible_damage !== "none") obs.push(`The description appears to indicate ${answers.visible_damage}, which may suggest the issue has been present for some time.`);
  if (answers.leak_active_now === "only sometimes" && !pattern) obs.push("The leak may be consistent with an intermittent pattern, possibly linked to use of a specific fitting or appliance.");
  if (answers.cu_trips === "yes" || answers.circuit_trips === "yes") obs.push("The circuit appears to be tripping, which may be consistent with a fault on the circuit rather than just the fitting.");
  if (answers.pressure_low === "yes" || answers.pressure_reading === "below 0.5") obs.push("Low boiler pressure is reported; this may point to a leak somewhere in the system.");
  const codeNoted = answers.fault_code_shown === "yes" || answers.fault_code_entered === "yes" || answers.fault_code_heating === "yes";
  if (codeNoted) {
    if (answers.fault_code_value && answers.fault_code_value.trim()) {
      obs.push(`Fault code reported: ${answers.fault_code_value.trim().toUpperCase()}. This may help an engineer narrow down the likely cause before visiting.`);
    } else {
      obs.push("A fault code is present, which may help an engineer narrow down the likely cause before visiting.");
    }
  }
  if (answers.boiler_model_known === "yes" && (answers.boiler_brand || answers.boiler_model)) {
    const brand = answers.boiler_brand ? answers.boiler_brand.trim() : "";
    const model = answers.boiler_model ? answers.boiler_model.trim() : "";
    const combined = [brand, model].filter(Boolean).join(" ");
    obs.push(`Boiler: ${combined}. May help with parts availability and warranty checks.`);
  }
  if (answers.water_entering_internally_now === "yes") obs.push("Water appears to be entering the property now, so temporary containment may help until a roofer can assess.");
  // Boiler install observations
  if (category === "boiler_install") {
    const btype = answers.bi_current_type;
    const cyl = answers.bi_cylinder;
    const sameLoc = answers.bi_same_location;
    const beds = answers.bi_bedrooms;
    const baths = answers.bi_bathrooms;
    const showers = answers.bi_showers;
    const rads = answers.bi_radiators;
    const working = answers.bi_boiler_working;

    if (answers.bi_floor && answers.bi_floor !== "not sure") obs.push("Boiler reported on " + answers.bi_floor + " level.");
    // Gas pipe caveat
    obs.push("Assumes existing gas supply is 22mm. Engineer to confirm on site.");

    // Determine install complexity
    const isConversion = (btype === "regular (heat only)" || btype === "back boiler" || btype === "system") && cyl === "yes";
    const isLocationChange = sameLoc === "no";
    const isComplex = isConversion || isLocationChange || btype === "back boiler";

    if (btype && btype !== "not sure") obs.push(`Current system reported as ${btype}.`);
    if (cyl === "yes") obs.push("Hot water cylinder present. May need removing if converting to combi.");
    if (isLocationChange) obs.push("Homeowner wants the boiler in a different location. Pipework and flue changes may be needed.");
    if (btype === "back boiler") obs.push("Back boiler replacement is a more complex job. Fireplace removal and new flue route likely needed.");
    if (working === "not working") obs.push("Current boiler is not working. Urgency may be higher.");
    if (showers === "3+" || baths === "3" || baths === "4+") obs.push("Higher hot water demand. A system boiler with unvented cylinder may be more suitable than a combi.");
    if (rads === "16+" || rads === "11-15") obs.push("Larger radiator count. Higher output boiler may be needed.");

    // Assessment line
    if (isComplex) {
      obs.push("Assessment: this may need a site survey before quoting due to conversion or relocation factors.");
    } else if (btype === "combi" && sameLoc === "yes") {
      obs.push("Assessment: this looks like a straightforward like-for-like swap. Engineer may be able to quote from the brief.");
    } else {
      obs.push("Assessment: engineer can review the brief and decide whether to quote or arrange an inspection.");
    }
  }

  // Appliance-specific observations
  if (answers.app_fault === "leaking" || answers.app_water_leak === "yes") obs.push("Water on the floor has been reported, which may need attention before the repair to prevent further damage.");
  if (answers.app_burning_smell === "yes") obs.push("A burning smell has been reported. The appliance should not be used until inspected.");
  if (answers.app_gas_smell_oven === "yes") obs.push("A gas smell from the oven or cooker has been reported. The appliance should not be used until a Gas Safe engineer has inspected.");
  if (answers.app_fault === "not heating" || answers.app_fault === "not cooling") obs.push("The appliance is not reaching temperature, which may point to an element, thermostat, or compressor issue.");
  if (answers.app_fault === "noisy") obs.push("Unusual noise may indicate worn bearings, a loose drum spider, or a failing motor.");
  if (answers.app_fault === "error code" && answers.app_error_value) obs.push(`Error code reported: ${answers.app_error_value.trim().toUpperCase()}. This may help an engineer identify the fault before visiting.`);
  if (answers.app_fault === "won't drain") obs.push("A drain fault may be caused by a blocked filter, failed pump, or kinked hose.");
  if (answers.app_age === "over 10 years") obs.push("Appliance is reported as over 10 years old. Repair economics vs replacement may be worth discussing with the homeowner.");
  if (answers.app_brand && answers.app_brand !== "not sure") {
    const model = answers.app_model ? answers.app_model.trim() : "";
    obs.push(`Appliance: ${answers.app_brand}${model ? " " + model : ""}. May help with parts sourcing.`);
  }


  if (obs.length === 0) obs.push("Nothing unusual stands out from the information provided, but a trade may need to inspect to confirm.");
  return obs;
}

function buildKeyQuestions(category, issueType, answers) {
  const issue = RULES.categories[category]?.issue_types[issueType];
  if (!issue) return [];
  return issue.questions.filter(q => !answers[q.id] || answers[q.id] === "unknown" || answers[q.id] === "unsure").map(q => q.label).slice(0, 5);
}

const gbp = n => `£${n.toLocaleString("en-GB")}`;

const formatBytes = (bytes) => {
  if (!bytes) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

const joinList = (arr) => {
  if (arr.length === 0) return "";
  if (arr.length === 1) return arr[0];
  if (arr.length === 2) return arr.join(" and ");
  return arr.slice(0, -1).join(", ") + ", and " + arr[arr.length - 1];
};

// ============================================================================
// BETA CONFIG (flip these for production)
// ============================================================================
const BETA = {
  showRange: false,       // indicative pricing hidden during beta
  showHireConfident: false, // removed for beta
};

// Brand config (change here for white-label)
const BRAND = {
  short: "SIO",
  full: "Spec-It-Out",
  briefLabel: "SIO (Spec-It-Out)",
  docLabel: "SIO · Job Brief",
};

// ============================================================================
// TRADE CONFIG (beta: hardcoded lookup, production: API-driven)
// ============================================================================
const TRADE_DIRECTORY = {
  "alpha-plumbing": { id: "alpha-plumbing", displayName: "Alpha Plumbing", phone: "+44 7700 900001", defaultCategory: "plumbing" },
  "smith-heating": { id: "smith-heating", displayName: "Smith Heating", phone: "07700 900002", defaultCategory: "boiler" },
  "sparks-electrical": { id: "sparks-electrical", displayName: "Sparks Electrical", phone: "00447700900003", defaultCategory: "electrical" },
  // Add real trades here during beta onboarding
};

// Task 1: Sanitize phone numbers for wa.me links
// Strips formatting, converts UK local (07...) and 00-prefix to international 44... format
function sanitizePhone(raw) {
  if (!raw) return "";
  let digits = raw.replace(/[\s\-()+ ]/g, "");        // strip all non-digits
  if (digits.startsWith("00")) digits = digits.slice(2); // 0044... → 44...
  if (digits.startsWith("0")) digits = "44" + digits.slice(1); // 07... → 447...
  return digits;
}

// Task 4: Lightweight validation — must be 10-15 digits starting with a country code
function isValidPhone(sanitized) {
  return /^\d{10,15}$/.test(sanitized) && !sanitized.startsWith("0");
}

// Task 2: Parse URL params with sanitized phone
function parseTradeParams() {
  try {
    const params = new URLSearchParams(window.location.search);
    const tradeId = params.get("trade");
    const cat = params.get("cat");
    const rawPhone = params.get("phone");
    const name = params.get("name");

    const dirEntry = tradeId ? TRADE_DIRECTORY[tradeId] : null;

    // Sanitize phone from URL param or directory, URL takes priority
    const phone = sanitizePhone(rawPhone || dirEntry?.phone || "");

    const result = {
      tradeId: tradeId || null,
      tradeName: name || dirEntry?.displayName || null,
      tradePhone: isValidPhone(phone) ? phone : null,
      defaultCategory: cat || dirEntry?.defaultCategory || null,
      isTradeReferred: !!(tradeId || rawPhone || name),
    };

    if (result.isTradeReferred) {
      track("trade_referral_detected", { tradeId: result.tradeId, category: result.defaultCategory, phoneValid: !!result.tradePhone });
    }

    return result;
  } catch { return { tradeId: null, tradeName: null, tradePhone: null, defaultCategory: null, isTradeReferred: false }; }
}

// Validate category param against RULES
function isValidCategory(cat) {
  return cat && RULES.categories && RULES.categories[cat];
}

// ============================================================================
// ANALYTICS (swap console.log for Plausible/Mixpanel when hosted)
// ============================================================================
const DEV = typeof window !== "undefined" && (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1");

function track(event, data) {
  try {
    if (DEV) console.log("[SIO]", event, data || "");
    // When Plausible is added: window.plausible?.(event, { props: data });
  } catch {}
}

// ============================================================================
// DESIGN TOKENS
// ============================================================================
const C = {
  bg: "#F0F3F7",
  surface: "#FFFFFF",
  ink: "#1E2C3C",
  ink2: "#4F5C6E",
  muted: "#95A0AC",
  accent: "#ED6E5A",
  accentDark: "#D55944",
  accentSoft: "#FCE9E5",
  success: "#25D366",
  line: "#DDE3EB",
  lineSoft: "#E9EEF3"
};

function StyleTokens() {
  return (
    <style>{`
      .font-sans { font-family: 'Plus Jakarta Sans', system-ui, -apple-system, sans-serif; letter-spacing: -0.01em; }
      @keyframes fadeUp { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: translateY(0); } }
      @keyframes fadeIn { from { opacity: 0; } to { opacity: 1; } }
      @keyframes scaleIn { from { opacity: 0; transform: scale(0.95); } to { opacity: 1; transform: scale(1); } }
      @keyframes pop { 0% { transform: scale(1); } 50% { transform: scale(1.05); } 100% { transform: scale(1); } }
      @keyframes softGlow {
        0%, 100% { box-shadow: 0 0 0 0 rgba(237, 110, 90, 0.35), 0 4px 14px rgba(237, 110, 90, 0.18); }
        50%      { box-shadow: 0 0 0 6px rgba(237, 110, 90, 0.08), 0 6px 18px rgba(237, 110, 90, 0.25); }
      }
      @keyframes pillGlow {
        0%, 100% { box-shadow: 0 2px 8px rgba(237, 110, 90, 0.25); }
        50%      { box-shadow: 0 2px 12px rgba(237, 110, 90, 0.4); }
      }
      .anim-fadeup { animation: fadeUp 0.45s cubic-bezier(0.2, 0.8, 0.2, 1) both; }
      .anim-fadein { animation: fadeIn 0.5s ease both; }
      .anim-scalein { animation: scaleIn 0.35s cubic-bezier(0.2, 0.8, 0.2, 1) both; }
      .anim-pop { animation: pop 0.3s ease; }
      button, a { -webkit-tap-highlight-color: transparent; }

      .press { transition: transform 0.12s ease, background-color 0.18s ease, border-color 0.18s ease, box-shadow 0.18s ease; }
      .press:active { transform: scale(0.97); }

      /* Interactive option cards: hover lift + coral glow for affordance, selected breathing glow */
      .opt {
        transition: transform 0.22s cubic-bezier(0.2, 0.8, 0.2, 1),
                    border-color 0.22s ease,
                    box-shadow 0.3s ease,
                    background-color 0.22s ease;
      }
      @media (hover: hover) {
        .opt:hover {
          transform: translateY(-2px);
          border-color: ${C.accent};
          box-shadow: 0 4px 16px rgba(237, 110, 90, 0.18);
        }
      }
      .opt:active { transform: scale(0.98); }
      .opt-active { animation: softGlow 2.8s ease-in-out infinite; }

      /* Pill chips: same treatment, scaled down */
      .pill {
        transition: transform 0.18s cubic-bezier(0.2, 0.8, 0.2, 1),
                    border-color 0.18s ease,
                    box-shadow 0.25s ease,
                    background-color 0.18s ease,
                    color 0.18s ease;
      }
      @media (hover: hover) {
        .pill:hover {
          transform: translateY(-1px);
          box-shadow: 0 2px 8px rgba(237, 110, 90, 0.15);
        }
      }
      .pill:active { transform: scale(0.97); }
      .pill-active { animation: pillGlow 2.6s ease-in-out infinite; }

      .hero-shadow { box-shadow: 0 4px 14px rgba(237, 110, 90, 0.25); }
      .card-shadow { box-shadow: 0 1px 3px rgba(30, 44, 60, 0.04), 0 4px 16px rgba(30, 44, 60, 0.04); }
    `}</style>
  );
}

// ============================================================================
// SHARED UI
// ============================================================================
function ProgressBar({ pct }) {
  return (
    <div className="fixed top-0 left-0 right-0 z-30 h-1" style={{ background: "transparent" }}>
      <div className="h-full transition-all duration-500 ease-out" style={{ width: `${pct}%`, background: C.accent }} />
    </div>
  );
}

function PillHeader({ stepLabel, sectionLabel, onBack, onReset }) {
  return (
    <div className="px-4 pt-3 pb-1 flex items-center gap-2">
      {onBack && (
        <button onClick={onBack} className="press w-12 h-12 rounded-full flex items-center justify-center flex-shrink-0"
          style={{ background: C.accent, color: "white" }}>
          <ArrowLeft className="w-5 h-5" strokeWidth={2.5} />
        </button>
      )}
      <div className="flex-1 rounded-full px-4 py-2.5 flex items-center justify-between"
        style={{ background: C.accent, color: "white" }}>
        <div className="inline-flex items-center gap-2">
          <span className="font-sans text-[18px] font-extrabold leading-none">SIO</span>
          <span className="font-sans text-[18px] font-light leading-none opacity-50">|</span>
          <span className="font-sans text-[14px] font-semibold leading-none">Spec-It-Out</span>
        </div>
        <div className="text-right leading-tight">
          <div className="font-sans text-[10px] opacity-90 font-medium">{stepLabel}</div>
          <div className="font-sans text-[13px] font-bold">{sectionLabel}</div>
        </div>
      </div>
      {onReset && (
        <button onClick={onReset} className="press w-10 h-10 rounded-full flex items-center justify-center flex-shrink-0"
          style={{ background: C.surfaceAlt, color: C.muted }}>
          <Trash2 className="w-4 h-4" strokeWidth={2} />
        </button>
      )}
    </div>
  );
}

function Card({ children, className = "" }) {
  return (
    <div className={`mx-4 mt-4 rounded-3xl p-6 card-shadow anim-fadeup ${className}`} style={{ background: C.surface }}>
      {children}
    </div>
  );
}

function CardProgress({ done, total }) {
  const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
  return (
    <div className="mt-5 pt-3" style={{ borderTop: `1px solid ${C.lineSoft}` }}>
      <div className="flex items-center justify-between mb-1.5">
        <span className="font-sans text-[11px] font-bold" style={{ color: pct >= 100 ? C.accent : C.muted }}>
          {pct >= 100 ? "All done" : `${done} of ${total}`}
        </span>
        {pct >= 100 && <Check className="w-3.5 h-3.5" style={{ color: C.accent }} strokeWidth={2.5} />}
      </div>
      <div className="h-1.5 rounded-full overflow-hidden" style={{ background: C.lineSoft }}>
        <div className="h-full rounded-full transition-all duration-500 ease-out" style={{ width: `${pct}%`, background: pct >= 100 ? C.accent : C.accent }} />
      </div>
    </div>
  );
}

function QuestionTitle({ children, highlights = [] }) {
  // Render text with words in `highlights` array shown in coral
  let text = children;
  let parts = [text];
  highlights.forEach(h => {
    const next = [];
    parts.forEach(p => {
      if (typeof p !== 'string') { next.push(p); return; }
      const re = new RegExp(`(${h})`, 'i');
      const split = p.split(re);
      split.forEach((s, i) => {
        if (i % 2 === 1) next.push(<span key={`${h}-${i}`} style={{ color: C.accent }}>{s}</span>);
        else if (s) next.push(s);
      });
    });
    parts = next;
  });
  return (
    <h2 className="font-sans text-[26px] leading-[1.15] font-extrabold" style={{ color: C.ink }}>
      {parts}
    </h2>
  );
}

function OptionButton({ active, onClick, icon: Icon, label, sublabel }) {
  return (
    <button onClick={onClick} className={`opt ${active ? 'opt-active' : ''} w-full rounded-2xl p-4 flex items-center gap-4 text-left`}
      style={{
        background: active ? C.accentSoft : C.surface,
        border: `2px solid ${active ? C.accent : C.line}`,
      }}>
      {Icon && (
        <div className="w-14 h-14 rounded-2xl flex items-center justify-center flex-shrink-0"
          style={{
            background: active ? "white" : C.bg,
            color: active ? C.accent : C.ink,
            transition: "background-color 0.25s ease, color 0.25s ease"
          }}>
          <Icon className="w-6 h-6" strokeWidth={1.75} />
        </div>
      )}
      <div className="flex-1">
        <div className="font-sans text-[17px] font-bold capitalize" style={{ color: C.ink }}>{label}</div>
        {sublabel && <div className="font-sans text-[12px] mt-0.5" style={{ color: C.muted }}>{sublabel}</div>}
      </div>
      {active && (
        <div className="w-6 h-6 rounded-full flex items-center justify-center flex-shrink-0 anim-pop" style={{ background: C.accent }}>
          <Check className="w-4 h-4" style={{ color: "white" }} strokeWidth={3} />
        </div>
      )}
    </button>
  );
}

function Pill({ active, onClick, children }) {
  return (
    <button onClick={onClick} className={`pill ${active ? 'pill-active' : ''} px-4 py-2.5 rounded-full font-sans text-[14px] font-semibold capitalize`}
      style={{
        background: active ? C.accent : C.surface,
        color: active ? "white" : C.ink,
        border: `2px solid ${active ? C.accent : C.line}`
      }}>
      {children}
    </button>
  );
}

function StickyBar({ children }) {
  return (
    <div className="fixed bottom-0 left-0 right-0 max-w-md mx-auto px-4 pb-5 pt-4 z-20"
      style={{ background: `linear-gradient(to top, ${C.bg} 70%, transparent)` }}>
      {children}
    </div>
  );
}

function PrimaryCta({ label, ready, onTap }) {
  return (
    <button onClick={ready ? onTap : undefined}
      className="press w-full rounded-full py-4 font-sans font-bold text-[16px] flex items-center justify-center gap-2"
      style={{
        background: ready ? C.accent : C.line,
        color: ready ? "white" : C.muted,
        cursor: ready ? "pointer" : "default",
        boxShadow: ready ? "0 4px 14px rgba(237, 110, 90, 0.25)" : "none"
      }}>
      {label} {ready && <ArrowRight className="w-5 h-5" strokeWidth={2.5} />}
    </button>
  );
}

// ============================================================================
// HOME
// ============================================================================
function HomeScreen({ onStart, onHistory, historyCount, tradeCtx }) {
  const referred = tradeCtx?.isTradeReferred && tradeCtx?.tradeName;
  return (
    <div className="min-h-screen relative overflow-hidden" style={{ background: C.bg }}>
      <div className="relative px-6 pt-12 pb-8">
        <div className="flex justify-between items-center mb-4 anim-fadeup">
          <div className="rounded-full px-6 py-3 inline-flex items-center gap-3" style={{ background: C.accent }}>
            <span className="font-sans text-[28px] font-extrabold leading-none" style={{ color: "white" }}>SIO</span>
            <span className="font-sans text-[28px] font-light leading-none" style={{ color: "rgba(255,255,255,0.6)" }}>|</span>
            <span className="font-sans text-[22px] font-semibold leading-none" style={{ color: "white" }}>Spec-It-Out</span>
          </div>
          <div className="font-sans text-[10px] uppercase tracking-widest font-bold px-2.5 py-1 rounded-full"
            style={{ background: C.ink, color: "white" }}>Beta</div>
        </div>

        {referred && (
          <div className="mb-8 anim-fadeup flex items-center gap-2 rounded-xl px-4 py-3" style={{ background: C.surface, border: `1.5px solid ${C.line}` }}>
            <Shield className="w-4 h-4 flex-shrink-0" style={{ color: C.accent }} strokeWidth={2} />
            <span className="font-sans text-[13px] font-bold" style={{ color: C.ink }}>
              Scoping tool for <span style={{ color: C.accent }}>{tradeCtx.tradeName}</span>
            </span>
          </div>
        )}

        <div className={referred ? "mb-8" : "mb-8 mt-8"}>
          <h1 className="font-sans text-[40px] leading-[1.05] font-extrabold anim-fadeup" style={{ color: C.ink, animationDelay: "0.1s" }}>
            Get a <span style={{ color: C.accent }}>quote-ready</span> brief in 2 minutes.
          </h1>
          <p className="font-sans text-[16px] leading-relaxed mt-5 anim-fadeup" style={{ color: C.ink2, animationDelay: "0.2s" }}>
            Takes about 2 minutes. Snap a couple of photos, answer a couple of quick questions, and get a brief you can send straight to {referred ? tradeCtx.tradeName : "a trade"} on WhatsApp.
          </p>
        </div>

        <div className="space-y-3 mb-10">
          {[
            { n: "1", t: "Show", d: "2 or more photos and an optional video" },
            { n: "2", t: "Tell", d: "A few quick details" },
            { n: "3", t: "Send", d: referred ? `Brief sent to ${tradeCtx.tradeName}` : "WhatsApp-ready brief, one tap" }
          ].map((s, i) => (
            <div key={s.n} className="flex gap-4 items-center p-4 rounded-2xl anim-fadeup"
              style={{ background: C.surface, animationDelay: `${0.3 + i * 0.08}s` }}>
              <div className="w-10 h-10 rounded-full flex items-center justify-center font-sans font-extrabold text-[16px] flex-shrink-0"
                style={{ background: C.accentSoft, color: C.accent }}>{s.n}</div>
              <div className="flex-1">
                <div className="font-sans text-[17px] font-bold" style={{ color: C.ink }}>{s.t}</div>
                <div className="font-sans text-[13px]" style={{ color: C.ink2 }}>{s.d}</div>
              </div>
            </div>
          ))}
        </div>

        <button onClick={onStart}
          className="press w-full rounded-full py-5 font-sans font-bold text-[16px] flex items-center justify-center gap-2 anim-fadeup hero-shadow"
          style={{ background: C.accent, color: "white", animationDelay: "0.55s" }}>
          Begin <ArrowRight className="w-5 h-5" strokeWidth={2.5} />
        </button>

        {historyCount > 0 && (
          <button onClick={onHistory}
            className="press w-full mt-3 rounded-full py-3.5 font-sans font-semibold text-[14px] anim-fadeup"
            style={{ background: "transparent", color: C.ink, border: `2px solid ${C.line}`, animationDelay: "0.6s" }}>
            Past briefs ({historyCount})
          </button>
        )}

        <p className="font-sans text-[12px] text-center mt-8 anim-fadeup" style={{ color: C.muted, animationDelay: "0.7s" }}>
          For gas, sparks, or flooding contact emergency services first.
        </p>
      </div>
    </div>
  );
}

// ============================================================================
// CATEGORY (Step 1)
// ============================================================================
function CategoryScreen({ state, update, onNext, onBack, onReset }) {
  const pct = 20;

  const pick = (k, v) => {
    update({ category: k, issueType: Object.keys(v.issue_types).length === 1 ? Object.keys(v.issue_types)[0] : "", answers: {}, room: "", extraNotes: "" }); track("category_selected", { category: k });
    setTimeout(onNext, 250);
  };

  return (
    <div className="min-h-screen pt-1" style={{ background: C.bg }}>
      <ProgressBar pct={pct} />
      <PillHeader stepLabel="Step 1 of 5" sectionLabel="Your issue" onBack={onBack} onReset={onReset} />

      <Card>
        <QuestionTitle highlights={["help with"]}>What do you need help with?</QuestionTitle>
        <div className="mb-5" />

        <div className="space-y-2.5">
          {Object.entries(RULES.categories).map(([k, v], i) => (
            <div key={k} className="anim-fadeup" style={{ animationDelay: `${i * 0.04}s` }}>
              <OptionButton
                active={state.category === k}
                onClick={() => pick(k, v)}
                icon={v.icon}
                label={v.label}
                sublabel={v.subtitle}
              />
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}

// ============================================================================
// BASICS (Step 2)
// ============================================================================
function BasicsScreen({ state, update, onNext, onBack, onReset }) {
  const issues = RULES.categories[state.category]?.issue_types || {};
  const issueKeys = Object.keys(issues);
  const showSubtype = issueKeys.length > 1;
  const pct = 40;
  const filteredRooms = useMemo(() => roomsForIssue(state.category, state.issueType, state.propertyType), [state.category, state.issueType, state.propertyType]);
  useEffect(() => { if (state.room && !filteredRooms.includes(state.room)) update({ room: "" }); }, [filteredRooms]);
  const postcodeOk = /^[A-Z]{1,2}[0-9][0-9A-Z]?(\s?[0-9][A-Z]{2})?$/i.test((state.postcode || "").trim());

  // Progressive reveal: each section unlocks after the previous is filled
  const hasIssue = !showSubtype || !!state.issueType;
  const hasProperty = hasIssue && !!state.propertyType;
  const hasRoom = hasProperty && !!state.room;
  const hasUrgency = hasRoom && !!state.urgency;
  const hasPostcode = hasUrgency && !!state.postcode?.trim() && postcodeOk;

  // Count how many fields are done (for mini progress)
  const fields = showSubtype ? 5 : 4;
  const done = (hasIssue ? 1 : 0) + (hasProperty ? 1 : 0) + (hasRoom ? 1 : 0) + (hasUrgency ? 1 : 0) + (hasPostcode ? 1 : 0) - (showSubtype ? 0 : 1);

  const ready = hasPostcode;

  return (
    <div className="min-h-screen pt-1" style={{ background: C.bg }}>
      <ProgressBar pct={pct} />
      <PillHeader stepLabel="Step 2 of 5" sectionLabel="The basics" onBack={onBack} onReset={onReset} />

      <Card>
        <div className="flex items-center justify-between mb-5">
          <QuestionTitle highlights={["basics"]}>The basics.</QuestionTitle>
          <span className="font-sans text-[11px] font-bold px-2 py-1 rounded-full" style={{ background: C.surfaceAlt, color: C.muted }}>{done}/{fields}</span>
        </div>

        <div className="space-y-5">
          {showSubtype && (
            <div className="anim-fadeup">
              <div className="font-sans text-[12px] uppercase tracking-wider font-bold mb-2" style={{ color: C.muted }}>Issue type</div>
              <div className="flex flex-wrap gap-2">
                {issueKeys.map(k => {
                  const isEmergency = !!issues[k].emergency;
                  const isActive = state.issueType === k;
                  if (isEmergency) {
                    return (
                      <button key={k} onClick={() => update({ issueType: k, answers: {} })}
                        className={`pill ${isActive ? 'pill-active' : ''} px-4 py-2.5 rounded-full font-sans text-[14px] font-bold capitalize inline-flex items-center gap-1.5`}
                        style={{ background: isActive ? "#DC2626" : "#FEF2F2", color: isActive ? "white" : "#991B1B", border: `2px solid ${isActive ? "#DC2626" : "#FCA5A5"}` }}>
                        <AlertTriangle className="w-3.5 h-3.5" strokeWidth={2.5} />{issues[k].label}
                      </button>
                    );
                  }
                  return <Pill key={k} active={isActive} onClick={() => update({ issueType: k, answers: {} })}>{issues[k].label}</Pill>;
                })}
              </div>
              {issues[state.issueType]?.emergency === "gas" && (
                <p className="font-sans text-[12px] mt-2 leading-relaxed" style={{ color: "#991B1B" }}>
                  Smell gas? Call <a href="tel:0800111999" className="font-bold underline">0800 111 999</a> now.
                </p>
              )}
            </div>
          )}

          {hasIssue && (
            <div className="anim-fadeup">
              <div className="font-sans text-[12px] uppercase tracking-wider font-bold mb-2" style={{ color: C.muted }}>Property type</div>
              <div className="flex flex-wrap gap-2">
                {PROPERTY_TYPES.map(p => <Pill key={p} active={state.propertyType === p} onClick={() => update({ propertyType: p })}>{p}</Pill>)}
              </div>
            </div>
          )}

          {hasProperty && (
            <div className="anim-fadeup">
              <div className="font-sans text-[12px] uppercase tracking-wider font-bold mb-2" style={{ color: C.muted }}>Room or area</div>
              <div className="flex flex-wrap gap-2">
                {filteredRooms.map(r => <Pill key={r} active={state.room === r} onClick={() => update({ room: r })}>{r}</Pill>)}
              </div>
            </div>
          )}

          {hasRoom && (
            <div className="anim-fadeup">
              <div className="font-sans text-[12px] uppercase tracking-wider font-bold mb-2" style={{ color: C.muted }}>Urgency</div>
              <div className="flex flex-wrap gap-2">
                {URGENCIES.map(u => <Pill key={u} active={state.urgency === u} onClick={() => update({ urgency: u })}>{u}</Pill>)}
              </div>
            </div>
          )}

          {hasUrgency && (
            <div className="anim-fadeup">
              <div className="font-sans text-[12px] uppercase tracking-wider font-bold mb-2" style={{ color: C.muted }}>Postcode</div>
              <input value={state.postcode} onChange={e => update({ postcode: e.target.value.toUpperCase() })} placeholder="e.g. SW2 1AA" maxLength={8}
                className="w-full rounded-2xl px-4 py-3.5 font-sans text-[15px] font-semibold outline-none uppercase tracking-wider"
                style={{ background: C.bg, border: `1.5px solid ${C.line}`, color: C.ink }} />
            </div>
          )}

          {hasPostcode && (
            <div className="anim-fadeup">
              <div className="font-sans text-[12px] uppercase tracking-wider font-bold mb-2" style={{ color: C.muted }}>Address (optional)</div>
              <input value={state.address} onChange={e => update({ address: e.target.value })} placeholder="e.g. 14 Oak Lane" maxLength={120}
                className="w-full rounded-2xl px-4 py-3.5 font-sans text-[15px] outline-none"
                style={{ background: C.bg, border: `1.5px solid ${C.line}`, color: C.ink }} />
            </div>
          )}

          {hasPostcode && (
            <div className="anim-fadeup">
              <button onClick={() => update({ insuranceClaim: state.insuranceClaim === "yes" ? "" : "yes" })}
                className="press w-full rounded-2xl px-4 py-3 flex items-center gap-3 text-left"
                style={{ background: state.insuranceClaim === "yes" ? C.accentSoft : C.surface, border: `1.5px solid ${state.insuranceClaim === "yes" ? C.accent : C.line}` }}>
                <div className="w-5 h-5 rounded flex items-center justify-center flex-shrink-0"
                  style={{ background: state.insuranceClaim === "yes" ? C.accent : "transparent", border: `2px solid ${state.insuranceClaim === "yes" ? C.accent : C.line}` }}>
                  {state.insuranceClaim === "yes" && <Check className="w-3 h-3" style={{ color: "white" }} strokeWidth={3} />}
                </div>
                <span className="font-sans text-[13px] font-bold" style={{ color: C.ink }}>Insurance claim</span>
              </button>
            </div>
          )}
        </div>
        <CardProgress done={done} total={fields} />
      </Card>

      <div className="h-28" />
      <StickyBar>
        <PrimaryCta label="Continue" ready={ready} onTap={onNext} />
      </StickyBar>
    </div>
  );
}

// ============================================================================
// UPLOAD (Step 3)
// ============================================================================
function UploadScreen({ state, update, urlSetRef, onNext, onBack, onReset }) {
  const fileInputRef = useRef();
  const galleryRef = useRef();
  const docInputRef = useRef();
  const cat = RULES.categories[state.category];
  const issueChips = cat?.issue_types?.[state.issueType]?.photo_chips;
  const photoChips = issueChips || cat?.photo_chips || ["Wide shot", "Close-up", "Detail"];
  const pct = 60;

  const MAX_MEDIA = 10;
  const MIN_PHOTOS = state.category === "boiler_install" ? 3 : 2;
  const [skipPhotos, setSkipPhotos] = useState(false);
  const photoCount = state.photos.filter(p => p.type !== 'video').length;
  const videoCount = state.photos.filter(p => p.type === 'video').length;

  const onPick = async (e) => {
    const files = Array.from(e.target.files || []);
    const newMedia = await Promise.all(
      files.slice(0, MAX_MEDIA - state.photos.length).map(async (f) => {
        const isVideo = f.type.startsWith('video/');
        let persistentFile;
        if (isVideo) {
          // Videos are large — keep original File reference (no ArrayBuffer copy)
          persistentFile = f;
        } else {
          // Images: copy into persistent Blob to survive screen navigation
          try {
            const buf = await f.arrayBuffer();
            const blob = new Blob([buf], { type: f.type });
            persistentFile = new File([blob], f.name, { type: f.type, lastModified: f.lastModified });
          } catch {
            persistentFile = f; // fallback to original if conversion fails
          }
        }
        const url = URL.createObjectURL(persistentFile);
        if (urlSetRef?.current) urlSetRef.current.add(url);
        return {
          file: persistentFile,
          url,
          name: f.name,
          type: isVideo ? 'video' : 'image'
        };
      })
    );
    update({ photos: [...state.photos, ...newMedia] });
    if (e.target) e.target.value = "";
  };

  const removeMedia = (idx) => {
    const m = state.photos[idx];
    if (m?.url) {
      URL.revokeObjectURL(m.url);
      if (urlSetRef?.current) urlSetRef.current.delete(m.url);
    }
    update({ photos: state.photos.filter((_, i) => i !== idx) });
  };

  const onPickDoc = (e) => {
    const files = Array.from(e.target.files || []);
    const newDocs = files.slice(0, 3 - state.documents.length).map(f => ({
      name: f.name,
      size: f.size,
      type: f.type
    }));
    update({ documents: [...state.documents, ...newDocs] });
    if (e.target) e.target.value = "";
  };

  const removeDoc = (idx) => {
    update({ documents: state.documents.filter((_, i) => i !== idx) });
  };

  let label = "Continue";
  let ready = true;
  if (!skipPhotos && photoCount < MIN_PHOTOS) {
    const need = MIN_PHOTOS - photoCount;
    label = `${need} more photo${need === 1 ? "" : "s"}`;
    ready = false;
  } else {
    label = "Nearly there, continue";
  }

  return (
    <div className="min-h-screen pt-1" style={{ background: C.bg }}>
      <ProgressBar pct={pct} />
      <PillHeader stepLabel="Step 3 of 5" sectionLabel="Show & tell" onBack={onBack} onReset={onReset} />

      <Card>
        <QuestionTitle highlights={["the problem"]}>Show us the problem.</QuestionTitle>
        <p className="font-sans text-[14px] mt-2 mb-5" style={{ color: C.ink2 }}>
          2 photos minimum. Video is optional.
        </p>

        <div className="font-sans text-[12px] uppercase tracking-wider font-bold mb-2.5 flex items-center justify-between" style={{ color: C.muted }}>
          <span>Photos <span className="opacity-70">· {photoCount}/{MIN_PHOTOS} min</span></span>
          {videoCount > 0 && <span className="opacity-70">{videoCount} video{videoCount === 1 ? "" : "s"}</span>}
        </div>

        <div className="flex gap-2 mb-4 flex-wrap">
          {photoChips.map(s => (
            <div key={s} className="flex items-center gap-1.5 px-3 py-1.5 rounded-full font-sans text-[11px] font-semibold"
              style={{ background: C.bg, color: C.ink2, border: `1px dashed ${C.line}` }}>
              <Camera className="w-3 h-3" /> {s}
            </div>
          ))}
        </div>



        <div className="grid grid-cols-3 gap-2 mb-2">
          {state.photos.map((p, i) => (
            <div key={i} className="aspect-square rounded-2xl overflow-hidden relative anim-scalein"
              style={{ background: C.bg, border: `1.5px solid ${C.line}` }}>
              {p.type === 'video' ? (
                <>
                  <video src={p.url} className="w-full h-full object-cover" muted playsInline preload="metadata" />
                  <div className="absolute bottom-1.5 left-1.5 font-sans text-[9px] uppercase tracking-wider font-bold px-1.5 py-0.5 rounded"
                    style={{ background: "rgba(30,44,60,0.85)", color: "white" }}>
                    Video
                  </div>
                </>
              ) : (
                <img src={p.url} alt="" className="w-full h-full object-cover" />
              )}
              <button onClick={() => removeMedia(i)}
                className="press absolute top-1.5 right-1.5 rounded-full p-1.5"
                style={{ background: "rgba(30,44,60,0.75)", color: "white" }}>
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          ))}
          {state.photos.length < MAX_MEDIA && (
            <div className="flex flex-col gap-1.5">
              <button onClick={() => fileInputRef.current?.click()}
                className="press aspect-square rounded-2xl flex flex-col items-center justify-center gap-1"
                style={{ background: C.bg, border: `2px dashed ${C.accent}`, color: C.accent }}>
                <Camera className="w-5 h-5" strokeWidth={2} />
                <span className="font-sans text-[10px] font-bold">Camera</span>
              </button>
              <button onClick={() => galleryRef.current?.click()}
                className="press rounded-xl py-2 flex items-center justify-center gap-1.5"
                style={{ background: C.surfaceAlt, color: C.ink2 }}>
                <Plus className="w-3.5 h-3.5" strokeWidth={2.5} />
                <span className="font-sans text-[11px] font-bold">Photos / videos</span>
              </button>
            </div>
          )}
        </div>
        <input ref={fileInputRef} type="file" accept="image/*" capture="environment" onChange={onPick} className="hidden" />
        <input ref={galleryRef} type="file" accept="image/*,video/*" multiple onChange={onPick} className="hidden" />

        {photoCount > 0 && photoCount < MIN_PHOTOS && (
          <div className="font-sans text-[12px] mt-3 px-3 py-2 rounded-lg"
            style={{ background: C.accentSoft, color: C.accentDark }}>
            {MIN_PHOTOS - photoCount} more photo{MIN_PHOTOS - photoCount === 1 ? "" : "s"} needed.
          </div>
        )}
        {photoCount >= MIN_PHOTOS && videoCount === 0 && state.photos.length < MAX_MEDIA && (
          <div className="font-sans text-[12px] mt-3 px-3 py-2 rounded-lg"
            style={{ background: C.bg, color: C.ink2, border: `1px solid ${C.lineSoft}` }}>
            ✓ Photos added. Optional: add a short video too.
          </div>
        )}
        {state.photos.length >= MAX_MEDIA && (
          <div className="font-sans text-[12px] mt-3 px-3 py-2 rounded-lg"
            style={{ background: C.bg, color: C.muted, border: `1px solid ${C.lineSoft}` }}>
            Maximum {MAX_MEDIA} items reached. Remove one to add more.
          </div>
        )}

        <div className="mt-6">
          <div className="font-sans text-[12px] uppercase tracking-wider font-bold mb-1.5" style={{ color: C.muted }}>
            Documents <span className="lowercase font-semibold opacity-70">(optional)</span>
          </div>


          {state.documents.length > 0 && (
            <div className="space-y-2 mb-2">
              {state.documents.map((d, i) => (
                <div key={i} className="flex items-center gap-3 p-3 rounded-2xl anim-scalein"
                  style={{ background: C.bg, border: `1.5px solid ${C.line}` }}>
                  <div className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0"
                    style={{ background: C.surface, color: C.ink2 }}>
                    <FileText className="w-4 h-4" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="font-sans text-[13px] font-bold truncate" style={{ color: C.ink }}>{d.name}</div>
                    <div className="font-sans text-[11px]" style={{ color: C.muted }}>{formatBytes(d.size)}</div>
                  </div>
                  <button onClick={() => removeDoc(i)} className="press p-2" style={{ color: C.muted }}>
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {state.documents.length < 3 && (
            <button onClick={() => docInputRef.current?.click()}
              className="press w-full rounded-2xl py-3.5 flex items-center justify-center gap-2"
              style={{ background: C.bg, border: `2px dashed ${C.muted}`, color: C.ink2 }}>
              <Plus className="w-4 h-4" strokeWidth={2.5} />
              <span className="font-sans text-[13px] font-bold">Add document</span>
            </button>
          )}
          <input ref={docInputRef} type="file" accept=".pdf,.doc,.docx,.txt,.csv,.xls,.xlsx" multiple onChange={onPickDoc} className="hidden" />
          <div className="font-sans text-[11px] mt-2" style={{ color: C.muted }}>
            PDF, Word, text · up to 3 files
          </div>
        </div>

        <div className="mt-6">
          <div className="font-sans text-[12px] uppercase tracking-wider font-bold mb-2.5" style={{ color: C.muted }}>
            Describe what's happening
          </div>
          <textarea value={state.freeText} onChange={e => update({ freeText: e.target.value })} rows={5}
            placeholder={descriptionPlaceholder(state.category, state.issueType)}
            className="w-full rounded-2xl px-4 py-3.5 font-sans text-[15px] resize-none outline-none leading-relaxed"
            style={{ background: C.bg, border: `1.5px solid ${C.line}`, color: C.ink }} />

        </div>



        <button onClick={() => setSkipPhotos(!skipPhotos)}
          className="press mt-3 w-full rounded-xl py-2.5 flex items-center justify-center gap-2 font-sans text-[12px] font-bold"
          style={{
            background: skipPhotos ? C.accent : C.bg,
            color: skipPhotos ? "white" : C.muted,
            border: `1.5px solid ${skipPhotos ? C.accent : C.line}`
          }}>
          <span>{skipPhotos ? "Photos skipped (testing mode)" : "Skip photos for now (testing only)"}</span>
        </button>
        <CardProgress done={skipPhotos ? MIN_PHOTOS : Math.min(photoCount, MIN_PHOTOS)} total={MIN_PHOTOS} />
      </Card>

      <div className="h-28" />
      <StickyBar>
        <PrimaryCta label={label} ready={ready} onTap={onNext} />
      </StickyBar>
    </div>
  );
}

// ============================================================================
// QUESTIONS (Step 4)
// ============================================================================
function FollowupInput({ fq, state, update }) {
  const value = state.answers[fq.id] || "";
  const [searchOpen, setSearchOpen] = useState(false);

  const setValue = (v) => {
    update({ answers: { ...state.answers, [fq.id]: v } });
  };

  if (fq.type === "text") {
    return (
      <div>
        <div className="font-sans text-[13px] font-bold mb-2" style={{ color: C.ink }}>{fq.label}</div>
        {fq.hint && (
          <div className="mb-2 rounded-lg p-2.5 flex gap-2 items-start" style={{ background: C.accentSoft }}>
            <Lightbulb className="w-3 h-3 flex-shrink-0 mt-0.5" style={{ color: C.accentDark }} strokeWidth={2.25} />
            <p className="font-sans text-[11.5px] leading-relaxed" style={{ color: C.accentDark }}>{fq.hint}</p>
          </div>
        )}
        <input
          type="text"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={fq.placeholder || ""}
          maxLength={fq.maxLength || 100}
          className="w-full rounded-xl px-3.5 py-2.5 font-sans text-[14px] outline-none"
          style={{ background: C.surface, border: `1.5px solid ${value ? C.accent : C.line}`, color: C.ink, transition: "border-color 0.18s ease" }}
        />
      </div>
    );
  }

  if (fq.type === "searchable") {
    const suggestions = fq.suggestions || [];
    const filtered = value.length > 0
      ? suggestions.filter(s => s.toLowerCase().includes(value.toLowerCase()) && s.toLowerCase() !== value.toLowerCase())
      : suggestions;
    const showDropdown = searchOpen && filtered.length > 0;

    return (
      <div>
        <div className="font-sans text-[13px] font-bold mb-2" style={{ color: C.ink }}>{fq.label}</div>
        {fq.hint && (
          <div className="mb-2 rounded-lg p-2.5 flex gap-2 items-start" style={{ background: C.accentSoft }}>
            <Lightbulb className="w-3 h-3 flex-shrink-0 mt-0.5" style={{ color: C.accentDark }} strokeWidth={2.25} />
            <p className="font-sans text-[11.5px] leading-relaxed" style={{ color: C.accentDark }}>{fq.hint}</p>
          </div>
        )}
        <div className="relative">
          <input
            type="text"
            value={value}
            onChange={(e) => { setValue(e.target.value); setSearchOpen(true); }}
            onFocus={() => setSearchOpen(true)}
            onBlur={() => setTimeout(() => setSearchOpen(false), 180)}
            placeholder={fq.placeholder || ""}
            className="w-full rounded-xl px-3.5 py-2.5 font-sans text-[14px] outline-none"
            style={{ background: C.surface, border: `1.5px solid ${value ? C.accent : C.line}`, color: C.ink, transition: "border-color 0.18s ease" }}
          />
          {showDropdown && (
            <div className="absolute left-0 right-0 mt-1 rounded-xl overflow-hidden anim-fadeup z-20"
              style={{ background: C.surface, border: `1.5px solid ${C.line}`, boxShadow: "0 8px 24px rgba(30,44,60,0.12)", maxHeight: "240px", overflowY: "auto" }}>
              {filtered.map(s => (
                <button
                  key={s}
                  onMouseDown={(e) => { e.preventDefault(); setValue(s); setSearchOpen(false); }}
                  className="w-full text-left px-3.5 py-2.5 font-sans text-[14px] press"
                  style={{ color: C.ink, borderBottom: `1px solid ${C.lineSoft}` }}
                >
                  {s}
                </button>
              ))}
            </div>
          )}
        </div>
        {value.length === 0 && (
          <div className="flex flex-wrap gap-1.5 mt-2.5">
            {suggestions.slice(0, 6).map(s => (
              <button
                key={s}
                onClick={() => setValue(s)}
                className="press px-2.5 py-1 rounded-full font-sans text-[11.5px] font-semibold"
                style={{ background: C.surface, color: C.ink2, border: `1px solid ${C.line}` }}
              >
                {s}
              </button>
            ))}
            <span className="px-1 py-1 font-sans text-[11.5px]" style={{ color: C.muted }}>or type your own</span>
          </div>
        )}
      </div>
    );
  }

  // Handle followups with options (pill picker) and/or freeText (text input)
  const hasOptions = fq.options && fq.options.length > 0;
  if (hasOptions || fq.freeText) {
    return (
      <div>
        <div className="font-sans text-[13px] font-bold mb-2" style={{ color: C.ink }}>{fq.label}</div>
        {fq.hint && (
          <div className="mb-2 rounded-lg p-2.5 flex gap-2 items-start" style={{ background: C.accentSoft }}>
            <Lightbulb className="w-3 h-3 flex-shrink-0 mt-0.5" style={{ color: C.accentDark }} strokeWidth={2.25} />
            <p className="font-sans text-[11.5px] leading-relaxed" style={{ color: C.accentDark }}>{fq.hint}</p>
          </div>
        )}
        {hasOptions && (
          <div className="flex flex-wrap gap-2 mb-2">
            {fq.options.map(o => (
              <Pill key={o} active={value === o} onClick={() => setValue(o)}>{o}</Pill>
            ))}
          </div>
        )}
        {fq.freeText && (
          <input
            type="text"
            value={hasOptions ? (fq.options.includes(value) ? "" : value) : value}
            onChange={(e) => setValue(e.target.value)}
            placeholder={fq.placeholder || "Type here"}
            maxLength={100}
            className="w-full rounded-xl px-3.5 py-2.5 font-sans text-[14px] outline-none"
            style={{ background: C.surface, border: `1.5px solid ${value && !fq.options?.includes(value) ? C.accent : C.line}`, color: C.ink }}
          />
        )}
      </div>
    );
  }

  return null;
}

function QuestionsScreen({ state, update, onNext, onBack, onReset }) {
  const issue = RULES.categories[state.category].issue_types[state.issueType];
  const questions = issue.questions;
  const answered = questions.filter(q => state.answers[q.id]).length;
  const needed = Math.min(4, questions.length);
  // Check if any active required followups are empty
  const hasEmptyRequired = questions.some(q => {
    if (!q.followups || !state.answers[q.id]) return false;
    const active = q.followups[state.answers[q.id]];
    if (!active) return false;
    return active.some(fq => fq.required && !state.answers[fq.id]?.trim());
  });
  const ready = answered >= needed && !hasEmptyRequired;
  const pct = 80;
  const [openHint, setOpenHint] = useState(null);
  const [editingQ, setEditingQ] = useState(null);

  // Progressive reveal: show answered questions + first unanswered
  const firstUnanswered = questions.findIndex(q => !state.answers[q.id]);
  const visibleCount = firstUnanswered === -1 ? questions.length : firstUnanswered + 1;

  let label = ready ? "Last step, generate brief" : `${needed - answered} more to go`;

  return (
    <div className="min-h-screen pt-1" style={{ background: C.bg }}>
      <ProgressBar pct={pct} />
      <PillHeader stepLabel="Step 4 of 5" sectionLabel="Quick questions" onBack={onBack} onReset={onReset} />

      <Card>
        <div className="flex items-center justify-between mb-5">
          <QuestionTitle highlights={["price it"]}>Help a trade price it.</QuestionTitle>
          <span className="font-sans text-[11px] font-bold px-2 py-1 rounded-full" style={{ background: C.surfaceAlt, color: C.muted }}>{answered}/{questions.length}</span>
        </div>

        <div className="space-y-5">
          {questions.slice(0, visibleCount).map((q, i) => {
            const isAnswered = !!state.answers[q.id];
            const isCurrent = i === firstUnanswered;
            const isEditing = editingQ === q.id;
            const hasActiveFollowups = q.followups && state.answers[q.id] && q.followups[state.answers[q.id]];
            const showFull = isCurrent || isEditing || !isAnswered || hasActiveFollowups;
            const isHintOpen = openHint === q.id;
            return (
              <div key={q.id} className={isCurrent ? "anim-fadeup" : ""}>
                {/* Answered: compact tappable row */}
                {isAnswered && !showFull ? (
                  <button onClick={() => setEditingQ(q.id)} className="press w-full flex items-center gap-2 py-1.5 text-left rounded-lg">
                    <Check className="w-3.5 h-3.5 flex-shrink-0" style={{ color: C.accent }} strokeWidth={2.5} />
                    <span className="font-sans text-[13px] flex-1" style={{ color: C.muted }}>{q.label}</span>
                    <span className="font-sans text-[13px] font-bold capitalize" style={{ color: C.ink2 }}>{state.answers[q.id]}</span>
                    <ChevronDown className="w-3 h-3 flex-shrink-0" style={{ color: C.muted }} strokeWidth={2} />
                  </button>
                ) : (
                  /* Full display: current or editing */
                  <div>
                    <div className="flex items-start gap-2 mb-3">
                      <span className="font-sans text-[11px] font-bold mt-1" style={{ color: C.muted }}>Q{String(i + 1).padStart(2, "0")}</span>
                      <span className="font-sans text-[16px] font-bold leading-snug flex-1" style={{ color: C.ink }}>{q.label}</span>
                      {q.hint && (
                        <button onClick={() => setOpenHint(isHintOpen ? null : q.id)}
                          className="press flex-shrink-0 mt-0.5 w-6 h-6 rounded-full flex items-center justify-center"
                          style={{ background: isHintOpen ? C.accent : "transparent", color: isHintOpen ? "white" : C.muted, border: `1.5px solid ${isHintOpen ? C.accent : C.line}` }}>
                          <HelpCircle className="w-3.5 h-3.5" strokeWidth={2.25} />
                        </button>
                      )}
                      {q.safety && (
                        <span className="font-sans text-[9px] uppercase tracking-wider font-bold px-1.5 py-0.5 rounded mt-1"
                          style={{ background: "#FEE2E2", color: "#B91C1C" }}>safety</span>
                      )}
                    </div>

                    {isHintOpen && q.hint && (
                      <div className="mb-3 rounded-xl anim-fadeup p-3 flex gap-2.5 items-start"
                        style={{ background: C.accentSoft, border: `1px solid ${C.accent}` }}>
                        <Lightbulb className="w-3.5 h-3.5 flex-shrink-0 mt-0.5" style={{ color: C.accentDark }} strokeWidth={2.25} />
                        <p className="font-sans text-[12.5px] leading-relaxed flex-1" style={{ color: C.accentDark }}>{q.hint}</p>
                      </div>
                    )}

                    <div className="flex flex-wrap gap-2">
                      {q.options.map(o => (
                        <Pill key={o} active={state.answers[q.id] === o} onClick={() => {
                          // Clear child followup values when parent answer changes
                          const cleaned = { ...state.answers, [q.id]: o };
                          if (q.followups) {
                            const allFollowupIds = Object.values(q.followups).flat().map(fq => fq.id);
                            allFollowupIds.forEach(fid => { delete cleaned[fid]; });
                          }
                          update({ answers: cleaned });
                          if (isEditing) setTimeout(() => setEditingQ(null), 200);
                        }}>{o}</Pill>
                      ))}
                    </div>

                    {q.followups && state.answers[q.id] && q.followups[state.answers[q.id]] && (
                      <div className="mt-4 ml-4 pl-4 space-y-4 anim-fadeup" style={{ borderLeft: `2px solid ${C.accent}` }}>
                        {q.followups[state.answers[q.id]].map(fq => (
                          <FollowupInput key={fq.id} fq={fq} state={state} update={update} />
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Availability, appears after enough questions answered */}
        {ready && (
          <div className="mt-6 pt-5 anim-fadeup" style={{ borderTop: `1px solid ${C.lineSoft}` }}>
            <div className="font-sans text-[12px] uppercase tracking-wider font-bold mb-2.5" style={{ color: C.muted }}>When works for you?</div>
            <div className="flex flex-wrap gap-2 mb-3">
              {["Today","Tomorrow","This week","Next week","Flexible"].map(d => (
                <Pill key={d} active={(state.availDays || []).includes(d)} onClick={() => {
                  const cur = state.availDays || [];
                  if (cur.includes(d)) { update({ availDays: cur.filter(x => x !== d) }); }
                  else if (d === "Flexible") { update({ availDays: ["Flexible"] }); }
                  else { update({ availDays: [...cur.filter(x => x !== "Flexible"), d] }); }
                }}>{d}</Pill>
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              {["Morning","Afternoon","Evening","Any time"].map(t => (
                <Pill key={t} active={(state.availTimes || []).includes(t)} onClick={() => {
                  const cur = state.availTimes || [];
                  if (cur.includes(t)) { update({ availTimes: cur.filter(x => x !== t) }); }
                  else if (t === "Any time") { update({ availTimes: ["Any time"] }); }
                  else { update({ availTimes: [...cur.filter(x => x !== "Any time"), t] }); }
                }}>{t}</Pill>
              ))}
            </div>
          </div>
        )}
        <CardProgress done={answered} total={questions.length} />
      </Card>

      <div className="h-28" />
      <StickyBar>
        <PrimaryCta label={label} ready={ready} onTap={onNext} />
      </StickyBar>
    </div>
  );
}

// ============================================================================
// BRIEF (Step 5)
// ============================================================================
function DocSection({ label, children }) {
  return (
    <div>
      <div className="font-sans text-[11px] uppercase tracking-wider font-bold mb-3 pb-2"
        style={{ color: C.muted, borderBottom: `1px solid ${C.lineSoft}` }}>{label}</div>
      {children}
    </div>
  );
}

function RangeBar({ label, range, accent, details, isOpen, onToggle }) {
  const hasDetails = !!details;
  return (
    <div className="rounded-2xl overflow-hidden" style={{ background: C.bg, border: `1.5px solid ${isOpen ? accent : C.line}`, transition: "border-color 0.2s ease" }}>
      <button
        onClick={hasDetails ? onToggle : undefined}
        className={hasDetails ? "press w-full text-left" : "w-full text-left"}
        style={{ cursor: hasDetails ? "pointer" : "default" }}
      >
        <div className="p-4">
          <div className="flex justify-between items-center mb-1.5 gap-3">
            <div className="flex items-center gap-2 flex-1 min-w-0">
              <div className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ background: accent }} />
              <div className="font-sans font-bold text-[14px]" style={{ color: C.ink }}>{label}</div>
            </div>
            <div className="font-sans text-[18px] font-extrabold flex-shrink-0" style={{ color: C.ink }}>
              {gbp(range[0])}<span className="opacity-60 mx-1.5 text-[14px]">to</span>{gbp(range[1])}
            </div>
          </div>
          <div className="flex justify-between items-end gap-3">
            <div className="font-sans text-[12px] leading-relaxed flex-1" style={{ color: C.ink2 }}>{range[2]}</div>
            {hasDetails && (
              <div className="flex items-center gap-1 flex-shrink-0 font-sans text-[11px] font-bold uppercase tracking-wider" style={{ color: accent }}>
                {isOpen ? "Less" : "More"}
                {isOpen ? <ChevronUp className="w-3.5 h-3.5" strokeWidth={2.5} /> : <ChevronDown className="w-3.5 h-3.5" strokeWidth={2.5} />}
              </div>
            )}
          </div>
        </div>
      </button>
      {hasDetails && isOpen && (
        <div className="px-4 pb-4 anim-fadeup space-y-3" style={{ borderTop: `1px solid ${C.lineSoft}`, paddingTop: "0.875rem" }}>
          <div>
            <div className="font-sans text-[10px] uppercase tracking-wider font-bold mb-1" style={{ color: C.muted }}>What's covered</div>
            <p className="font-sans text-[13px] leading-relaxed" style={{ color: C.ink }}>{details.includes}</p>
          </div>
          <div>
            <div className="font-sans text-[10px] uppercase tracking-wider font-bold mb-1" style={{ color: C.muted }}>What pushes it up</div>
            <p className="font-sans text-[13px] leading-relaxed" style={{ color: C.ink2 }}>{details.factors}</p>
          </div>
        </div>
      )}
    </div>
  );
}

function BriefScreen({ state, update, onBack, onSave, onHome, tradeCtx }) {
  useEffect(() => { track("brief_generated", { category: state.category, issueType: state.issueType }); }, []);
  const { category, issueType, answers, freeText, photos, propertyType, room, urgency, postcode, extraNotes, insuranceClaim, availDays, availTimes, address } = state;
  const issue = RULES.categories[category].issue_types[issueType];
  const cat = RULES.categories[category];
  const safety = useMemo(() => evaluateSafety(category, issueType, answers, freeText), [category, issueType, answers, freeText]);
  const minData = useMemo(() => hasMinData(category, issueType, answers, photos), [category, issueType, answers, photos]);
  const missingForRange = useMemo(() => getMissingForRange(category, issueType, answers, photos), [category, issueType, answers, photos]);
  const summary = useMemo(() => buildSummary(category, issueType, answers, freeText), [category, issueType, answers, freeText]);
  const observations = useMemo(() => buildObservations(category, issueType, answers, freeText), [category, issueType, answers, freeText]);
  const pattern = useMemo(() => detectPattern(category, issueType, answers, freeText), [category, issueType, answers, freeText]);
  const keyQs = useMemo(() => buildKeyQuestions(category, issueType, answers), [category, issueType, answers]);


  const postcodeAdded = postcode && postcode.trim().length >= 2;
  const showRange = BETA.showRange && postcodeAdded && minData && safety.level !== "urgent" && issue.bands;

  const briefIdRef = useRef(null);
  if (!briefIdRef.current) briefIdRef.current = Date.now().toString().slice(-6);

  const hasVideo = photos.some(p => p.type === 'video');
  const photoCount = photos.filter(p => p.type !== 'video').length;
  const docCount = (state.documents || []).length;

  const attachmentParts = [];
  if (photoCount > 0) attachmentParts.push(`${photoCount} photo${photoCount === 1 ? '' : 's'}`);
  if (hasVideo) attachmentParts.push("a short video");
  if (docCount > 0) attachmentParts.push(`${docCount} document${docCount === 1 ? '' : 's'}`);

  const whatsappMsg = useMemo(() => {
    // Priority order for key answers (trades care most about these)
    const priorityByCategory = {
      plumbing: ["leak_active_now", "leak_source", "water_type", "can_isolate", "visible_damage", "near_electrics",
                 "toilet_issue", "leak_location", "water_overflowing",
                 "tap_issue", "tap_side", "isolators_visible",
                 "rad_issue", "leak_origin", "boiler_pressure_low"],
      electrical: ["socket_issue", "burning_smell_or_heat", "cu_trips", "socket_count",
                   "light_issue", "buzz_smell_heat", "circuit_trips", "light_count"],
      boiler: ["fault_code_value", "boiler_brand", "boiler_model",
               "fault_code_entered", "fault_code_shown", "fault_code_heating",
               "boiler_model_known", "pressure_reading",
               "heating_working", "heating_problem", "hw_state", "hw_working",
               "leak_under_boiler", "boiler_leak_signs",
               "heating_hw_state", "drops_again", "all_rads_cold", "thermostat_calling"],
      roofing: ["roof_issue", "water_entering_internally_now", "roof_height", "loft_access"],
      boiler_install: ["bi_current_type", "bi_bedrooms", "bi_bathrooms", "bi_cylinder", "bi_floor", "bi_same_location", "bi_radiators", "boiler_brand", "boiler_model"]
    };

    const priorityIds = priorityByCategory[category] || [];
    const ordered = [
      ...priorityIds.filter(id => answers[id]).map(id => [id, answers[id]]),
      ...Object.entries(answers).filter(([k]) => !priorityIds.includes(k))
    ];

    // Build a flat map of all questions including followups, so we can find labels for nested fields
    const allQuestions = [];
    issue.questions.forEach(q => {
      allQuestions.push(q);
      if (q.followups) {
        Object.values(q.followups).forEach(arr => arr.forEach(fq => allQuestions.push(fq)));
      }
    });

    const topAnswers = ordered.slice(0, 6).map(([k, v]) => {
      const q = allQuestions.find(q => q.id === k);
      if (!q) return null;
      const label = q.label || "";
      const cleanQ = label.replace(/[?:.]+$/, "");

      // Pattern hint for plumbing leaks
      const isLeakActive = k === "leak_active_now" && v === "only sometimes" && pattern;
      const suffix = isLeakActive ? ` (seems linked to ${pattern} use)` : "";

      // Plumbing: merge source + water type
      if (k === "leak_source" && answers.water_type && answers.water_type !== "unknown") {
        return `${cleanQ}: ${v} (${answers.water_type} water)`;
      }
      if (k === "water_type" && answers.leak_source && answers.leak_source !== "unknown") {
        return null;
      }

      // Boiler: merge brand + model into a single bullet, suppress the parent yes/no
      if (k === "boiler_brand") {
        const brand = (v || "").trim();
        const model = (answers.boiler_model || "").trim();
        const combined = [brand, model].filter(Boolean).join(" ");
        return `Boiler: ${combined}`;
      }
      if (k === "boiler_model") return null; // merged into boiler_brand line above
      if (k === "boiler_model_known" && answers.boiler_brand) return null; // suppress parent if child filled

      // Boiler: merge fault code yes + value into one bullet
      if (k === "fault_code_value") {
        const code = (v || "").trim().toUpperCase();
        return code ? `Fault code: ${code}` : null;
      }
      if ((k === "fault_code_entered" || k === "fault_code_shown" || k === "fault_code_heating")
          && answers.fault_code_value && answers.fault_code_value.trim()) {
        return null; // suppress parent if child filled
      }

      return `${cleanQ}: ${v}${suffix}`;
    }).filter(Boolean).slice(0, 4);

    const plainDescription = freeText && freeText.trim().length > 0
      ? freeText.trim()
      : summary.replace(/^The homeowner reports /, "").replace(/\.$/, "");

    const postcodeBit = postcodeAdded ? ` (${postcode.toUpperCase()})` : "";
    const issueLabel = issue.label.toLowerCase();
    const urgencyBit = urgency && urgency !== "just getting quotes" ? `\n\nUrgency: ${urgency}.` : "";

    const attachBits = [];
    if (photoCount > 0) attachBits.push(`${photoCount} photo${photoCount === 1 ? '' : 's'}`);
    if (hasVideo) attachBits.push("a short video");
    if (docCount > 0) attachBits.push(`${docCount} doc${docCount === 1 ? '' : 's'}`);
    const attachLine = attachBits.length > 0 ? `Attached: ${joinList(attachBits)}.` : "";

    return `Hi, can you quote for a ${issueLabel} at my ${propertyType} in the ${room}${postcodeBit}?${urgencyBit}

What's happening: ${plainDescription}

${attachLine}${attachLine ? "\n\n" : ""}Key details:
${topAnswers.map(a => `• ${a}`).join("\n")}${extraNotes && extraNotes.trim() ? `\n\nNotes: ${extraNotes.trim()}` : ""}${insuranceClaim === "yes" ? `\n\nThis is for an insurance claim, so I'll need an itemised written quote with your insurance/public liability details.` : insuranceClaim === "not sure yet" ? `\n\nThere's a chance this may go through insurance, so an itemised quote would be helpful.` : ""}

Can you estimate from this, or do you need a visit? Also, would this be a quote or an estimate?${(availDays?.length || availTimes?.length) ? `\n\nAvailability: ${[...(availDays || []), ...(availTimes || [])].join(", ")}` : ""}

Thanks.\n\n---\nPowered by SIO | Spec-It-Out\nBetter job enquiries. Faster quotes.\nspecitout.co.uk${tradeCtx?.isTradeReferred ? `\nBrief prepared for ${tradeCtx.tradeName}` : ""}`;
  }, [answers, issue, propertyType, room, summary, freeText, postcodeAdded, postcode, urgency, photoCount, hasVideo, docCount, category, pattern, extraNotes, insuranceClaim, availDays, availTimes, address, tradeCtx]);

  const fullBrief = useMemo(() => {
    const lines = [];
    lines.push(`SIO (Spec-It-Out): ${cat.label} · ${issue.label}`);
    lines.push(`${propertyType} · ${room} · ${urgency}`);
    if (postcodeAdded) lines.push(`Postcode: ${postcode.toUpperCase()}`);
    if (address) lines.push(`Address: ${address}`);
    if (availDays?.length || availTimes?.length) lines.push(`Availability: ${[...(availDays || []), ...(availTimes || [])].join(", ")}`);
    if (insuranceClaim === "yes") lines.push(`Insurance claim: YES (itemised quote required)`);
    else if (insuranceClaim === "not sure yet") lines.push(`Insurance claim: possibly (itemised quote preferred)`);
    lines.push("");
    lines.push("SUMMARY"); lines.push(summary); lines.push("");

    // Boiler details section: only when we have at least one of code or brand or model
    if (category === "boiler") {
      const code = (answers.fault_code_value || "").trim().toUpperCase();
      const brand = (answers.boiler_brand || "").trim();
      const model = (answers.boiler_model || "").trim();
      if (code || brand || model) {
        lines.push("BOILER DETAILS");
        if (brand || model) lines.push(`• Make and model: ${[brand, model].filter(Boolean).join(" ")}`);
        if (code) lines.push(`• Fault code: ${code}`);
        lines.push("");
      }
    }

    if (attachmentParts.length > 0) {
      lines.push("ATTACHMENTS");
      lines.push(`• ${joinList(attachmentParts)}`);
      lines.push("");
    }
    lines.push("WHAT CAN BE SEEN SO FAR"); observations.forEach(o => lines.push(`• ${o}`)); lines.push("");
    if (keyQs.length) { lines.push("STILL TO CONFIRM"); keyQs.forEach(q => lines.push(`• ${q}`)); lines.push(""); }
    if (extraNotes && extraNotes.trim()) {
      lines.push("NOTES FROM HOMEOWNER");
      lines.push(extraNotes.trim());
      lines.push("");
    }
    lines.push("NEXT PHOTOS"); issue.next_photos.forEach(n => lines.push(`• ${n}`)); lines.push("");
    if (safety.level === "urgent") {
      lines.push("⚠ URGENT SAFETY FLAG");
      lines.push(RULES.disclaimers.safety_urgent);
      safety.reasons.forEach(r => lines.push(`• ${r}`));
      if (safety.triggeredTypes && safety.triggeredTypes.includes("gas")) {
        lines.push("Gas emergency: 0800 111 999 (National Gas Emergency Service, free 24/7)");
      }
      lines.push("");
    }
    if (showRange) {
      lines.push("INDICATIVE RANGE (BETA)");
      if (issue.price_driver) {
        lines.push(`Why the range is wide: ${issue.price_driver}`);
        lines.push("");
      }
      const b = issue.bands;
      const bd = issue.band_details;
      const bandLine = (key, label) => {
        lines.push(`${label}: ${gbp(b[key][0])} to ${gbp(b[key][1])}. ${b[key][2]}`);
        if (bd && bd[key]) {
          lines.push(`  What's covered: ${bd[key].includes}`);
          lines.push(`  What pushes it up: ${bd[key].factors}`);
        }
      };
      bandLine("budget", "Budget");
      bandLine("typical", "Typical");
      bandLine("worst", "Worst-case");
      lines.push(""); lines.push(RULES.disclaimers.range);
    }
    lines.push("");
    lines.push("Homeowner note: keep this brief, the quote, and any agreed changes in writing. A clear paper trail helps if anything goes wrong later.");
    return lines.join("\n");
  }, [cat, issue, propertyType, room, urgency, postcode, postcodeAdded, summary, observations, keyQs, safety, showRange, attachmentParts, extraNotes, category, answers, insuranceClaim]);

  // Structured brief payload (for future CRM/webhook/email integration)
  const briefJSON = useMemo(() => ({
    id: briefIdRef.current,
    timestamp: new Date().toISOString(),
    trade: tradeCtx?.isTradeReferred ? { id: tradeCtx.tradeId, name: tradeCtx.tradeName, phone: tradeCtx.tradePhone } : null,
    category,
    issueType,
    propertyType,
    room,
    urgency,
    postcode: postcodeAdded ? postcode.toUpperCase() : null,
    address: address || null,
    insuranceClaim: insuranceClaim === "yes",
    summary,
    answers,
    freeText: freeText || null,
    observations,
    keyQuestions: keyQs,
    safetyLevel: safety.level,
    safetyReasons: safety.reasons,
    photoCount,
    videoCount: photos.filter(p => p.type === "video").length,
    docCount: state.documents?.length || 0,
    availability: {
      days: availDays || [],
      times: availTimes || []
    }
  }), [category, issueType, propertyType, room, urgency, postcode, postcodeAdded, address, insuranceClaim, summary, answers, freeText, observations, keyQs, safety, photoCount, photos, availDays, availTimes]);

  useEffect(() => { if (DEV) console.log("[SIO] Brief JSON:", briefJSON); }, [briefJSON]);

  const [copied, setCopied] = useState("");
  const copyText = async (text, which) => {
    try { await navigator.clipboard.writeText(text); setCopied(which); setTimeout(() => setCopied(""), 1800); } catch (e) {}
  };

  // Task 3: Resilient WhatsApp send — validated trade phone or generic fallback
  const sendWhatsApp = () => {
    track("whatsapp_clicked", { category, tradeId: tradeCtx?.tradeId });
    const phone = tradeCtx?.tradePhone;
    const encoded = encodeURIComponent(whatsappMsg);
    if (phone && isValidPhone(phone)) {
      window.location.href = `https://wa.me/${phone}?text=${encoded}`;
    } else {
      window.location.href = `https://wa.me/?text=${encoded}`;
    }
  };

  // Try native share (mobile: sends photos via share sheet)
  const [shareError, setShareError] = useState("");
  const shareWithPhotos = async () => {
    track("share_with_photos", { category, photoCount });
    setShareError("");
    const files = photos.filter(p => p.file).map(p => p.file);

    if (!files.length) { setShareError("No photo files found. Try re-adding your photos."); return false; }
    if (!navigator.share) { setShareError("Share not supported on this browser. Photos sent separately."); return false; }
    if (!navigator.canShare) { setShareError("canShare not available. Photos sent separately."); return false; }

    // Attempt 1: text + files together (works on Android + newer iOS)
    try {
      const payload1 = { text: whatsappMsg, files };
      if (navigator.canShare(payload1)) {
        await navigator.share(payload1);
        return true;
      }
    } catch (e) {
      if (e.name === "AbortError") return false;
    }

    // Attempt 2: files only (iOS sometimes only supports files OR text)
    try {
      const payload2 = { files };
      if (navigator.canShare(payload2)) {
        await navigator.share(payload2);
        setTimeout(() => {
          const phone = tradeCtx?.tradePhone;
          const encoded = encodeURIComponent(whatsappMsg);
          window.location.href = phone && isValidPhone(phone) ? `https://wa.me/${phone}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
        }, 1000);
        return true;
      } else {
        setShareError("Your phone cannot share these files directly. Photos will need to be attached manually in WhatsApp.");
      }
    } catch (e) {
      if (e.name === "AbortError") return false;
      setShareError("Share failed: " + (e.message || "unknown error"));
    }

    return false;
  };

  const [photoSent, setPhotoSent] = useState(false);
  const hasPhotos = photos.length > 0;

  const handleSend = async () => {
    if (hasPhotos) {
      const shared = await shareWithPhotos();
      if (!shared) {
        // Share failed or not supported (desktop) — send text, prompt for photos
        sendWhatsApp();
        setPhotoSent(true);
      }
    } else {
      sendWhatsApp();
    }
  };

  return (
    <div className="min-h-screen pt-1 pb-32" style={{ background: C.bg }}>
      <ProgressBar pct={100} />
      <PillHeader stepLabel="Step 5 of 5" sectionLabel="Your brief" onBack={onBack} />

      <Card>
        <QuestionTitle highlights={["ready"]}>Your brief is ready.</QuestionTitle>
        <p className="font-sans text-[14px] mt-2" style={{ color: C.ink2 }}>
          Send straight to a tradesperson, they'll quote much faster.
        </p>
      </Card>

      <div className="mx-4 mt-4 rounded-3xl overflow-hidden card-shadow anim-scalein" style={{ background: C.surface }}>
        <div className="p-6 pb-5" style={{ background: C.ink, color: "white" }}>
          <div>
            <div className="flex items-center justify-between mb-3">
              <div className="font-sans text-[10px] uppercase tracking-wider font-bold opacity-70">
                {tradeCtx?.tradeName ? `SIO brief for ${tradeCtx.tradeName}` : "SIO · Job Brief"}
              </div>
              <div className="font-sans text-[10px] opacity-70 font-bold">#{briefIdRef.current}</div>
            </div>
            <div className="font-sans text-[26px] font-extrabold leading-tight">
              {cat.label} <span className="opacity-40">·</span> {issue.label}
            </div>
            <div className="flex gap-1.5 mt-3 flex-wrap">
              {[propertyType, room, urgency, postcode.toUpperCase(), address].filter(Boolean).map(t => (
                <span key={t} className="font-sans text-[11px] font-semibold px-2.5 py-1 rounded-full capitalize"
                  style={{ background: "rgba(255,255,255,0.15)" }}>{t}</span>
              ))}
              {insuranceClaim === "yes" && (
                <span className="font-sans text-[11px] font-bold px-2.5 py-1 rounded-full uppercase tracking-wider"
                  style={{ background: C.accent, color: "white" }}>Insurance claim</span>
              )}
              {insuranceClaim === "not sure yet" && (
                <span className="font-sans text-[11px] font-semibold px-2.5 py-1 rounded-full"
                  style={{ background: "rgba(237,110,90,0.3)", color: "white" }}>Maybe insurance</span>
              )}
            </div>
          </div>
        </div>

        <div className="p-6 space-y-6">
          {safety.level === "urgent" && (
            <div className="rounded-2xl overflow-hidden anim-fadeup" style={{ background: "#FEF2F2", border: "1.5px solid #FCA5A5" }}>
              <div className="p-4 flex gap-3 items-start">
                <AlertTriangle className="w-5 h-5 flex-shrink-0 mt-0.5" style={{ color: "#DC2626" }} />
                <div className="flex-1">
                  <div className="font-sans text-[16px] font-extrabold mb-1" style={{ color: "#991B1B" }}>High priority</div>
                  <p className="font-sans text-[13px] mb-2" style={{ color: "#7F1D1D" }}>{RULES.disclaimers.safety_urgent}</p>
                  <ul className="font-sans text-[12.5px] space-y-1 leading-relaxed" style={{ color: "#991B1B" }}>
                    {safety.reasons.map((r, i) => {
                      const clean = r.replace(/:\s*(yes|no)\s*$/i, "").replace(/^\s*·\s*/, "").trim();
                      if (!clean || clean === "yes" || clean === "no" || clean.length < 4) return null;
                      return <li key={i}>· {clean}</li>;
                    }).filter(Boolean)}
                  </ul>
                </div>
              </div>

              {/* Simplified safety note, gas number only */}
              {safety.triggeredTypes && safety.triggeredTypes.includes("gas") && (
                <div className="px-4 pb-3">
                  <p className="font-sans text-[12px]" style={{ color: "#991B1B" }}>
                    Gas emergency: call <a href="tel:0800111999" className="font-bold underline">0800 111 999</a> (free, 24/7). Your brief is ready to send below.
                  </p>
                </div>
              )}
            </div>
          )}

          {safety.level === "caution" && safety.cautions && safety.cautions.length > 0 && (
            <div className="rounded-2xl p-4 anim-fadeup" style={{ background: "#FFFBEB", border: "1.5px solid #FCD34D" }}>
              <div className="flex gap-3 items-start">
                <AlertTriangle className="w-5 h-5 flex-shrink-0 mt-0.5" style={{ color: "#B45309" }} />
                <div>
                  <div className="font-sans text-[15px] font-extrabold mb-1" style={{ color: "#78350F" }}>Worth knowing</div>
                  <ul className="font-sans text-[13px] space-y-1" style={{ color: "#78350F" }}>
                    {safety.cautions.map((c, i) => <li key={i}>· {c}</li>)}
                  </ul>
                </div>
              </div>
            </div>
          )}

          <DocSection label="Summary">
            <p className="font-sans text-[15px] leading-relaxed" style={{ color: C.ink }}>{summary}</p>
          </DocSection>

          {category === "boiler" && ((answers.fault_code_value && answers.fault_code_value.trim()) || (answers.boiler_brand && answers.boiler_brand.trim()) || (answers.boiler_model && answers.boiler_model.trim())) && (
            <DocSection label="Boiler details">
              <ul className="space-y-1.5">
                {(answers.boiler_brand || answers.boiler_model) && (
                  <li className="font-sans text-[14px] flex gap-2.5 items-baseline" style={{ color: C.ink }}>
                    <Flame className="w-3.5 h-3.5 flex-shrink-0 self-center" style={{ color: C.muted }} />
                    <span><span className="font-semibold" style={{ color: C.muted }}>Make and model:</span> {[answers.boiler_brand, answers.boiler_model].filter(s => s && s.trim()).join(" ")}</span>
                  </li>
                )}
                {answers.fault_code_value && answers.fault_code_value.trim() && (
                  <li className="font-sans text-[14px] flex gap-2.5 items-baseline" style={{ color: C.ink }}>
                    <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0 self-center" style={{ color: C.accent }} />
                    <span><span className="font-semibold" style={{ color: C.muted }}>Fault code:</span> <span className="font-mono font-bold">{answers.fault_code_value.trim().toUpperCase()}</span></span>
                  </li>
                )}
              </ul>
            </DocSection>
          )}

          {attachmentParts.length > 0 && (
            <DocSection label="Attachments">
              {/* Photo/video thumbnail gallery */}
              {photos.length > 0 && (
                <div className="grid grid-cols-4 gap-1.5 mb-3">
                  {photos.map((p, i) => (
                    <div key={i} className="aspect-square rounded-lg overflow-hidden" style={{ background: C.surfaceAlt }}>
                      {p.type === 'video' ? (
                        <video src={p.url} className="w-full h-full object-cover" muted playsInline preload="metadata" />
                      ) : (
                        <img src={p.url} className="w-full h-full object-cover" alt={`Photo ${i + 1}`} />
                      )}
                    </div>
                  ))}
                </div>
              )}
              <ul className="space-y-1.5">
                {(state.documents || []).map((d, i) => (
                  <li key={i} className="font-sans text-[14px] flex gap-2.5 items-center" style={{ color: C.ink2 }}>
                    <FileText className="w-3.5 h-3.5 flex-shrink-0" style={{ color: C.muted }} />
                    <span className="truncate">{d.name}</span>
                  </li>
                ))}
              </ul>
            </DocSection>
          )}

          <DocSection label="What can be seen">
            <ul className="space-y-2">
              {observations.map((o, i) => (
                <li key={i} className="flex gap-2.5">
                  <span className="font-sans text-[11px] font-bold mt-1 flex-shrink-0" style={{ color: C.accent }}>{String(i + 1).padStart(2, "0")}</span>
                  <span className="font-sans text-[14px] leading-relaxed" style={{ color: C.ink2 }}>{o}</span>
                </li>
              ))}
            </ul>
          </DocSection>

          {extraNotes && extraNotes.trim() && (
            <DocSection label="Notes from the homeowner">
              <p className="font-sans text-[14px] leading-relaxed italic" style={{ color: C.ink2 }}>
                "{extraNotes.trim()}"
              </p>
            </DocSection>
          )}

          <DocSection label="WhatsApp message">
            <div className="rounded-2xl p-4 font-sans text-[13px] leading-relaxed whitespace-pre-wrap"
              style={{ background: C.bg, color: C.ink, border: `1.5px solid ${C.line}` }}>
              {whatsappMsg}
            </div>
          </DocSection>
        </div>
      </div>

      {/* HERO CTA */}
      <div className="mx-4 mt-4">
        <button onClick={handleSend}
          className="press w-full rounded-full py-5 font-sans font-extrabold text-[16px] flex items-center justify-center gap-2.5"
          style={{ background: C.success, color: "white", boxShadow: "0 8px 24px rgba(37, 211, 102, 0.3)" }}>
          <MessageCircle className="w-5 h-5" /> {hasPhotos ? (tradeCtx?.tradeName ? `Send to ${tradeCtx.tradeName}` : "Send brief + photos") : (tradeCtx?.tradeName ? `Send to ${tradeCtx.tradeName}` : "Send via WhatsApp")}
        </button>

        {/* After text-only send, prompt user to attach photos manually */}
        {shareError && (
          <div className="mt-2 rounded-xl p-3" style={{ background: "#FEF3C7", border: "1px solid #FCD34D" }}>
            <p className="font-sans text-[12px]" style={{ color: "#92400E" }}>{shareError}</p>
          </div>
        )}

        {photoSent && hasPhotos && (
          <div className="mt-3 rounded-2xl p-4 anim-fadeup" style={{ background: C.surfaceAlt }}>
            <div className="font-sans text-[13px] font-bold mb-1.5" style={{ color: C.ink }}>
              Now send your photos
            </div>
            <p className="font-sans text-[12.5px] leading-relaxed mb-2" style={{ color: C.ink2 }}>
              WhatsApp opened with the text brief. To add your {photoCount} photo{photoCount === 1 ? "" : "s"}:
            </p>
            <ol className="font-sans text-[12.5px] leading-relaxed space-y-1" style={{ color: C.ink2 }}>
              <li>1. Open the WhatsApp chat you just sent to</li>
              <li>2. Tap the <strong>attach</strong> icon (paperclip or +)</li>
              <li>3. Select your photos from your gallery</li>
              <li>4. Send</li>
            </ol>
          </div>
        )}

        <button onClick={() => copyText(whatsappMsg, "wa")}
          className="press w-full mt-2 py-2.5 font-sans text-[14px] font-semibold" style={{ color: C.ink2 }}>
          {copied === "wa" ? "Copied" : "or copy text instead"}
        </button>
        <p className="font-sans text-[11px] text-center mt-1" style={{ color: C.muted }}>
          {hasPhotos ? "On mobile, photos are shared together. On desktop, attach photos in WhatsApp after sending." : "Not a diagnosis or quote. A trade confirms final price."}
        </p>
      </div>

      <div className="grid grid-cols-3 gap-2 mx-4 mt-4">
        <button onClick={() => copyText(fullBrief, "full")}
          className="press rounded-2xl py-3 font-sans text-[12px] font-bold flex flex-col items-center justify-center gap-1.5"
          style={{ background: C.surface, color: C.ink, border: `1.5px solid ${C.line}` }}>
          <FileText className="w-4 h-4" />
          {copied === "full" ? "Copied" : "Full brief"}
        </button>
        <button onClick={() => window.print()}
          className="press rounded-2xl py-3 font-sans text-[12px] font-bold flex flex-col items-center justify-center gap-1.5"
          style={{ background: C.surface, color: C.ink, border: `1.5px solid ${C.line}` }}>
          <Download className="w-4 h-4" /> PDF
        </button>
        <button onClick={() => onSave({ fullBrief, summary, catLabel: cat.label, issueLabel: issue.label })}
          className="press rounded-2xl py-3 font-sans text-[12px] font-bold flex flex-col items-center justify-center gap-1.5"
          style={{ background: C.surface, color: C.ink, border: `1.5px solid ${C.line}` }}>
          <Save className="w-4 h-4" /> Save
        </button>
      </div>


      <button onClick={onHome} className="press w-full mt-4 font-sans text-[14px] font-semibold py-3" style={{ color: C.ink2 }}>
        Start another brief →
      </button>
    </div>
  );
}

// ============================================================================
// HISTORY
// ============================================================================
function HistoryScreen({ briefs, onBack, onDelete }) {
  return (
    <div className="min-h-screen pt-1 pb-10" style={{ background: C.bg }}>
      <PillHeader stepLabel="Archive" sectionLabel="Past briefs" onBack={onBack} />
      {briefs.length === 0 ? (
        <Card>
          <p className="font-sans text-[15px]" style={{ color: C.ink2 }}>No saved briefs yet.</p>
        </Card>
      ) : (
        <div className="space-y-3 px-4 mt-4">
          {briefs.map((b, i) => (
            <div key={b.id} className="rounded-2xl p-4 anim-fadeup card-shadow"
              style={{ background: C.surface, animationDelay: `${i * 0.05}s` }}>
              <div className="flex justify-between items-start mb-1">
                <div className="font-sans text-[16px] font-extrabold" style={{ color: C.ink }}>{b.catLabel} · {b.issueLabel}</div>
                <button onClick={() => onDelete(b.id)} className="press p-1" style={{ color: C.muted }}><Trash2 className="w-4 h-4" /></button>
              </div>
              <div className="font-sans text-[11px] mb-2 font-semibold" style={{ color: C.muted }}>{new Date(b.created).toLocaleString()}</div>
              <div className="font-sans text-[14px] leading-relaxed overflow-hidden" style={{ color: C.ink2, display:'-webkit-box', WebkitLineClamp:2, WebkitBoxOrient:'vertical' }}>{b.summary}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ============================================================================
// APP
// ============================================================================
const INITIAL_STATE = {
  category: "", issueType: "", propertyType: "", room: "", postcode: "", urgency: "",
  photos: [], documents: [], freeText: "", answers: {}, extraNotes: "", insuranceClaim: "", availDays: [], availTimes: [], address: ""
};

export default function App() {
  const [screen, setScreen] = useState("home");
  const [state, setState] = useState(INITIAL_STATE);
  const [briefs, setBriefs] = useState(() => { try { const s=localStorage.getItem("sio_briefs"); return s?JSON.parse(s):[]; } catch { return []; } });
  useEffect(() => { try { localStorage.setItem("sio_briefs", JSON.stringify(briefs)); } catch {} }, [briefs]);

  // Trade referral context (parsed once on mount)
  const [tradeCtx] = useState(() => parseTradeParams());

  // Prevent accidental back-button exit mid-flow
  useEffect(() => {
    if (screen === "home" || screen === "history") return;
    const handleBeforeUnload = (e) => {
      e.preventDefault();
      e.returnValue = "";
    };
    // Push a dummy history entry so back button triggers popstate instead of leaving
    window.history.pushState({ sio: true }, "");
    const handlePopState = (e) => {
      if (window.confirm("Leave SIO? Your progress will be lost.")) {
        window.history.back();
      } else {
        window.history.pushState({ sio: true }, "");
      }
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    window.addEventListener("popstate", handlePopState);
    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
      window.removeEventListener("popstate", handlePopState);
    };
  }, [screen]);

  // On mount: if trade link has a valid category, preselect and start at basics
  useEffect(() => {
    if (tradeCtx.isTradeReferred && tradeCtx.defaultCategory && isValidCategory(tradeCtx.defaultCategory)) {
      const cat = tradeCtx.defaultCategory;
      const issueTypes = Object.keys(RULES.categories[cat].issue_types);
      setState(s => ({ ...s, category: cat, issueType: issueTypes.length === 1 ? issueTypes[0] : "" }));
      setScreen("basics");
    }
  }, []);
  const update = (patch) => setState(s => {
    const next = { ...s, ...patch };
    try { sessionStorage.setItem("sio_progress", JSON.stringify({ ...next, photos: [], documents: [] })); } catch {}
    return next;
  });

  // Restore mid-flow progress on mount (survives tab switch / accidental close)
  useEffect(() => {
    try {
      const saved = sessionStorage.getItem("sio_progress");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.category) {
          setState(s => ({ ...s, ...parsed }));
          // Jump to the right screen based on what's filled
          if (parsed.category && !parsed.propertyType) setScreen("basics");
          else if (parsed.propertyType && parsed.photos?.length === 0) setScreen("upload");
          else if (parsed.propertyType) setScreen("questions");
        }
      }
    } catch {}
  }, []);

  // Track all created object URLs in a ref so cleanup catches photos added later
  const urlSetRef = useRef(new Set());

  useEffect(() => {
    const set = urlSetRef.current;
    return () => {
      set.forEach((u) => URL.revokeObjectURL(u));
      set.clear();
    };
  }, []);

  const reset = () => {
    state.photos.forEach(p => {
      if (p?.url) {
        URL.revokeObjectURL(p.url);
        urlSetRef.current.delete(p.url);
      }
    });
    setState(INITIAL_STATE); try { sessionStorage.removeItem("sio_progress"); } catch {}
    setScreen("home");
  };
  const save = ({ fullBrief, summary, catLabel, issueLabel }) => {
    const id = Date.now();
    setBriefs(b => [{ id, fullBrief, summary, catLabel, issueLabel, created: id }, ...b]);
  };

  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const handleReset = () => setShowResetConfirm(true);
  const confirmReset = () => { setShowResetConfirm(false); reset(); };

  return (
    <>
      <StyleTokens />
      <div className="font-sans min-h-screen" style={{ background: C.bg }}>
        <div className="max-w-md mx-auto relative">
          {screen === "home" && <HomeScreen
            onStart={() => {
              if (tradeCtx.isTradeReferred && tradeCtx.defaultCategory && isValidCategory(tradeCtx.defaultCategory)) {
                setScreen("basics");
              } else {
                setScreen("category");
              }
            }}
            onHistory={() => setScreen("history")}
            historyCount={briefs.length}
            tradeCtx={tradeCtx}
          />}
          {screen === "category" && <CategoryScreen state={state} update={update} onNext={() => setScreen("basics")} onBack={() => setScreen("home")} onReset={handleReset} />}
          {screen === "basics" && <BasicsScreen state={state} update={update} onNext={() => { track("basics_completed", { category: state.category, issueType: state.issueType }); setScreen("upload"); }} onBack={() => setScreen("category")} onReset={handleReset} />}
          {screen === "upload" && <UploadScreen state={state} update={update} urlSetRef={urlSetRef} onNext={() => { track("upload_completed", { photos: state.photos.length }); setScreen("questions"); }} onBack={() => setScreen("basics")} onReset={handleReset} />}
          {screen === "questions" && <QuestionsScreen state={state} update={update} onNext={() => { track("questions_completed", { answered: Object.keys(state.answers).length }); setScreen("brief"); }} onBack={() => setScreen("upload")} onReset={handleReset} />}
          {screen === "brief" && <BriefScreen state={state} update={update} onBack={() => setScreen("questions")} onSave={save} onHome={reset} tradeCtx={tradeCtx} />}
          {screen === "history" && <HistoryScreen briefs={briefs} onBack={() => setScreen("home")} onDelete={(id) => setBriefs(b => b.filter(x => x.id !== id))} />}
        </div>
      </div>

      {showResetConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center px-6" style={{ background: "rgba(15,23,36,0.5)" }}>
          <div className="w-full max-w-sm rounded-3xl p-6 anim-fadeup" style={{ background: "white" }}>
            <div className="font-sans text-[18px] font-extrabold mb-2" style={{ color: C.ink }}>Start over?</div>
            <p className="font-sans text-[14px] mb-5" style={{ color: C.ink2 }}>This will clear everything and take you back to the beginning.</p>
            <button onClick={confirmReset}
              className="press w-full rounded-full py-3.5 font-sans font-bold text-[15px] mb-2"
              style={{ background: "#DC2626", color: "white" }}>
              Yes, start over
            </button>
            <button onClick={() => setShowResetConfirm(false)}
              className="press w-full rounded-full py-3 font-sans font-semibold text-[14px]"
              style={{ color: C.muted }}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </>
  );
}
