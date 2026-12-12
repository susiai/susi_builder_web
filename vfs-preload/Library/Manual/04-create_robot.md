# Create Robots

Open [Create Robot](https://susi.ai/create_robot.html) in the main menu immediately after [Create App](03-template.md). On smaller screens, choose **Create Robot** from **Go to page**.

A new workspace includes ten starter archetypes and their wireframes. The creator shows the profiles saved in the current workspace.

If your workspace has no robot profiles, **Create Robot** automatically shows the starter archetypes and previews their wireframes. You can pick one immediately. Browsing the choices leaves your existing workspace unchanged. When you choose **Create Robot** to save your first robot, Builder adds the starter profiles and their missing wireframes. It skips names already used by other profiles and keeps existing wireframes and settings.

Builder saves the robot, starter profiles and wireframes together. If creation fails, none of those changes are saved. If the robot name is taken, enter a different name and try again. If another tab changed the selected profile, copy any draft text you want to keep before reloading the creator.

If a profile's model is missing, you can still explore the archetypes. Choose another **Robot icon** or add an OBJ to `/Library/Wireframe/` in File Explorer and reload the creator to use it.

1. Under **Robot identity**, **Choose an archetype** opens automatically. Select a tile to load its wireframe, behavior, and function blocks. **Companion** listens for conversation, **Scout** watches for interesting updates, and **Lookout** notices camera changes. Other archetypes help organize knowledge, monitor resources, work on authorized tasks, investigate observations, discover leads, present findings, or reflect on experiences.
2. Enter a unique **Robot name**. Choose a **Robot icon** from the Library OBJ presets or previously saved copies. The **Companion** profile uses **headroom**, a grinning portrait with swept-back blond hair and dark wraparound sunglasses. After creation, use [Wireframe Designer](05-robot-build-tools/05-robot_build_wireframe.md) to edit the icon for this robot.
3. Under the name and icon, open **Inside the mind** to shape this robot’s starting behavior. **Instructions** guide how it acts. **Mission** gives it a goal, such as “Tell me when a parcel arrives.” **Knowledge** gives it context, such as “Deliveries usually arrive at the side door.” The creator adds editable guidance about the Mind files to the archetype’s instructions. Mission supplies the long-term objective and Knowledge supplies the first note. The short-term plan starts empty. Close the panel when you finish, or skip it to use the defaults. You can switch archetypes and return to your draft, including a field you deliberately cleared. Reloading or leaving the creator discards these unsaved drafts.
4. In **Function blocks**, select a tile to add its sensor or emitter. Select it again to remove it. For example, give **Lookout** a microphone and a **Question Alert** alongside its camera. The checkboxes and counts show your selection. You can leave either group empty.
5. The **Genesis chamber** previews the selected wireframe, robot name, purpose, and function blocks as you edit. Choose **Pause rotation** to inspect the model. Open **Purpose, tools and log limits** to edit its short description, choose additional tools, or adjust the limits for grouping and learning from sensor logs.
6. Choose **Create Robot**. Builder saves a stopped Automation instance with its Mind files under `/Agents/<name>/Mind/` and settings in the adjacent `agent.json` and opens its [Robot page](03-robot.md) with the saved name in the address, for example `robot.html?name=Scout`. Choose **Activate Robot** on the dashboard to start it with its assigned sensors.

Builder stores saved [Robot profiles](05-robot-build-tools/02-robot_profiles.md) in `agentDefinitions` in the workspace’s `/config.json`. Follow **Robot Profiles** inside the archetype picker to edit a saved profile. Use the creator fields to personalize one robot. Its `agent.json` stores its source profile key and a copy of the starting settings. Editing or deleting the parent later leaves the robot’s abilities, logs, and learned knowledge intact.

Selecting an archetype updates the page address. Bookmark the address to reopen that starting profile. Individual edits in the creator belong to the current form.

For a **Robot icon**, choose **light cycle** for an enclosed racing bike, **crab** for a stepped arcade crab, **police box** for a lantern-topped police box (`police_box.obj`), or **enterprise** for the classic twin-nacelle starship (`enterprise.obj`). New workspaces include these models in `/Library/Wireframe/`. The icon picker lists the OBJ files in your workspace.

Choose **bird of prey** for a ship with lowered wings and a long neck (`bird_of_prey.obj`). Rotate the model to see the overlapping feather-shaped plates on the wings and the horseshoe collar around the bridge.

The **Scout** profile uses **viper**, a wedge-shaped space fighter. **Screen Coach** uses **grid**, a corridor lined with geometric towers.

Choose **recognizer** for the grid patrol vehicle. The front view shows the inward-facing feet. Rotate it slightly to see the gaps between the hovering shoulder blocks and the faceted cockpit.

Choose **robot** for the tracked robot with tilted binocular eyes and one raised gripper. Turn it sideways to see the folding neck and the wheels inside each track.

Choose **rocket** for a pointed capsule with a broad oval window. Turn it to see the three curved landing fins and the open arches between them.

Choose **glider** for four generations of a Game of Life glider. In Wireframe Designer, pause rotation and set **Azimuth** and **Elevation** to 0° to read the five-cube patterns from left to right.

Choose **matrix** for green digital rain. At 0° azimuth and elevation, the glyphs line up in fifteen vertical columns. Rotate the model to see the gaps between strips at different depths.

Choose **keyboard** for a compact German QWERTZ keyboard. Look for the tall Enter key and the separate arrow keys, then tilt the view to see the tapered sides of the keycaps.

Choose **coupler** to see how a telephone handset fits an acoustic modem. Follow the coiled cord from the rotary phone to the handset resting in the modem’s two rubber cups.

Choose **world** for a flat, monochrome world map with historical borders, coastlines and island chains. For a head-on view in Wireframe Designer, set rotation speed, azimuth and elevation to zero.

Choose **globe** to see those same outlines wrap around a transparent, rotating Earth. The near coastlines glow more brightly, and the far-side borders show through the oceans.

Choose **susi** for the SUSI.AI logo. Its front follows the SVG lettering, with one model unit per SVG point. Rotate it to see the uniform depth of the ten separate contours.

Choose **beach house** for a coastal stilt house. Rotate it to follow the outside staircase up to the veranda, or lower the viewing angle to look beneath the raised floor.

Choose **death star** for the spherical station with a recessed dish.

Choose **human** (`human.obj`) for a full-length figure with one hand at the hip. As it rotates, follow the narrow band of scan lines around the ribcage to see how the shoulders turn relative to the pelvis.

## Try a starting capability

Open **Capability check** in the Genesis chamber to inspect assignments and follow setup links. Those links open a separate tab so the draft stays open. Choose **Create Robot** and then **Activate Robot** to try a task on its dashboard. For a terminal reading, choose **Open terminal** on the Terminal tile, enter your text and select **Send line**.

| Archetype | First task |
| --- | --- |
| Companion | Activate the robot and send a greeting. To speak, allow microphone access and pause after introducing yourself. The first message loads the browser chat model and the first recording loads Whisper Tiny. |
| Scout | Add a page you can read in Sensors → Web page text. Change the page text after the baseline and ask Scout to report the update. |
| Lookout | Allow camera access, change the scene, and inspect the Camera stack. Choose a vision-capable model to interpret the picture. |
| Archivist | Send “Remember that the prototype is on shelf B” in Terminal, then ask where the prototype is. |
| Caretaker | Send a resource status such as “Coolant is below minimum” in Terminal and ask for a warning. |
| Operator | Send a task request in Terminal and ask for a choice between two options. Answer the Question Alert and ask Operator to log the decision. For an external application action, discover its tool in MCP Connections and select that specific tool before use. |
| Scientist | Send two measurements in Terminal and ask for a hypothesis and one follow-up question. |
| Screen Coach | Use a chat model with image input and tool calls. Enable spoken playback in Voice Models, activate the robot, and share a monitor with the Screen sensor. It compares snapshots and speaks a short, actionable hint when one would help. During routine work it stays quiet. |
| Broadcaster | Send a short bulletin in Terminal and ask for a notification or chime. For a spoken bulletin, add the Speech Emitter and ask the robot to read it aloud. |
| Philosopher | Send an observation in Terminal and ask for an alternative interpretation. Allow microphone access if you prefer to speak. |

A tool-capable model is required for actions such as showing a question, playing a sound or writing a memory file. Expand the function list to see the registered names for your current selection.
