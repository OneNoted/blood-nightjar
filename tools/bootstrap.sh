set -eu

rev=543fb88ec255ab785ac9098b5693c81f5394a580
root=".tools/transfusion-$rev"
if [ ! -x "$root/target/release/transfusion" ]; then
    git init -q "$root"
    git -C "$root" fetch -q --depth=1 https://github.com/AfkaraLP/transfusion.git "$rev"
    git -C "$root" checkout -q --detach FETCH_HEAD
    test "$(git -C "$root" rev-parse HEAD)" = "$rev"
    CARGO_TARGET_DIR="$PWD/$root/target" TRANSFUSION_RUNTIME=0 cargo build --locked --release --jobs 2 --manifest-path "$root/Cargo.toml"
fi
ln -sfn "transfusion-$rev/target/release/transfusion" .tools/blood
.tools/blood --version
