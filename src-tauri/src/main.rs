mod catalog;
mod store;
mod trust;
#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let (v, _) = catalog::refresh().await?;
    println!("{}", v["serial"]);
    Ok(())
}
mod library;
