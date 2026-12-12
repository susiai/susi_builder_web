# Wireframe Designer

Open **Robot Build Tools → Wireframe Designer** and choose an existing robot. You can also choose **Edit wireframe** on the [robot dashboard](../03-robot.md) to open the designer with that robot selected. To design a robot’s appearance in an empty workspace, start with [Create a robot](../04-create_robot.md). You can also edit a standalone OBJ from File Explorer before creating any robots.

1. In **Choose a robot**, select the instance whose shape you want to change. Its current Wavefront OBJ appears in the preview. **OBJ file in workspace** shows the absolute VFS path of the file being displayed. The status under File chat shows where the next edit will be saved.
2. Use **Rotation speed** to set degrees per second, or set it to zero to pause. **Azimuth** turns the view around the vertical axis and **Elevation** tilts it up or down. The preview starts paused if your system requests reduced motion.
3. In **File chat**, describe a change and choose **Apply AI edit**. For example, ask “Add an antenna centered on top of the head, with a short crossbar.” A successful edit updates the preview, the dashboard and the robot’s gallery icon. **Cancel edit** stops a running request. **Undo AI edit** restores the previous shape while the edit is selected in this tab.
4. To download the edited OBJ, open `/Agents/<robot name>/wireframe.obj` in [File Explorer](../05-build-tools/04-app_build_explorer.md). The first edit saves a robot-owned OBJ. Other robots using the same starting model keep their own appearance. The file follows the robot when renamed and is removed with it when deleted.

File chat uses the Builder profile and model configured in [Robot Profiles](02-robot_profiles.md) and [Chat Models](../07-configuration/01-configuration_chat_models.md). Enable **Edit file** or **Write file** for Builder. If another tab changes the robot or its model during an edit, choose **Reload** and review the current shape before trying again.

Use UTF-8 OBJ files with vertices and line segments or polygon faces. Every Builder OBJ preview draws a transparent wireframe. Faces appear as outlines, so you can see the edges on the far side as the model turns. Materials and textures are ignored. The preview supports up to 2 million characters, 20,000 vertices, and 20,000 unique edges per file. If an AI edit produces invalid geometry, the status explains the error and the robot keeps its previous shape.

To explore the **Philosopher** preset, open `/Library/Wireframe/brain.obj` and set **Rotation speed** to zero. Set **Azimuth** to −12° and **Elevation** to 5° to face the amber processor. Follow its circuit traces through the folds of the cortex. Below the ridged pink cerebellum, the brainstem ends in a gold connector inside a scan ring. Turn **Azimuth** to 78° to see the gap between the two hemispheres.

For colored line art, use OBJ polylines (`l`) and give every vertex three RGB values from 0 to 1 after its coordinates. Each segment uses its starting vertex’s color. Open `/Library/Wireframe/matrix.obj` to see how shades of green distinguish the trails from their bright tips.

Open `/Library/Wireframe/globe.obj` and turn **Azimuth** to follow a coastline from the bright foreground to the dimmer far side. The globe uses plain OBJ lines and the same depth-based glow as `sphere.obj`.

Open `/Library/Wireframe/dna.obj` to follow the two spiral ribbons up to the open fork. Pause rotation and turn **Azimuth** to see the ring-shaped bases edge-on and face-on.

The **Caretaker** preset uses `/Library/Wireframe/hand.obj`. Turn the wrist sideways to see how the fingertips curl toward the palm, then rotate to the back to inspect the nails and tendons.

The name in the page address follows the robot selected for editing, including when its workspace folder is renamed.


## Edit an OBJ by its workspace path

Select an OBJ in [File Explorer](../05-build-tools/04-app_build_explorer.md) to preview its geometry. Choose the pencil beside its name to edit that file in Wireframe Designer. For example, a file saved at `/Models/cube.obj` opens at `robot_build_wireframe.html?file=/Models/cube.obj`. Explorer encodes spaces and special characters when it builds the link.

To inspect the Babel fish’s flared lips, open `/Library/Wireframe/babel_fish.obj` and pause rotation. At 0° **Elevation**, set **Azimuth** to 180° for its left-facing profile or −90° to look into the mouth.

In file mode, **Apply AI edit** and **Undo AI edit** write to the displayed path. Opening a shared Library preset this way changes the shape for every robot that references it. To change only one robot, open the designer from its dashboard or use **Choose a robot**. If the file has moved, open it again from Explorer. If another tab changed it, use **Reload** to review the current geometry.
