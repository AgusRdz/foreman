# Written by scripts/package-manifests.sh for each release; do not edit by hand.
class Foreman < Formula
  desc "Local workspace for running and supervising parallel Claude Code sessions"
  homepage "https://github.com/AgusRdz/foreman"
  version "0.9.44"
  license "MIT"

  on_macos do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.44/foreman-darwin-arm64.tar.gz"
      sha256 "ef615456305075cd619be74c96d76918c7d661989f4ee341f9f7b9323066b47b"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.44/foreman-darwin-x64.tar.gz"
      sha256 "22d1f2c8eb66cedaeb909a9611b45d3451eef4d2080615203515190102ed3f34"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.44/foreman-linux-arm64.tar.gz"
      sha256 "b24616376fd3816c79e41d95c3ef764f52501fb5fcfcf164238e1e311eb1117a"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.44/foreman-linux-x64.tar.gz"
      sha256 "2b49fa1bc860355fe7eb96035518b2a13f7599a96f365f60b7c756a5149ba35d"
    end
  end

  def install
    libexec.install Dir["*"]
    bin.install_symlink libexec/"foreman"
  end

  def caveats
    <<~EOS
      To finish, add foreman's hooks to Claude Code and start it at every logon:
        foreman install-hooks
        foreman install-autostart
      Then open http://127.0.0.1:7430. Homebrew updates it: brew upgrade agusrdz/foreman/foreman
    EOS
  end

  test do
    assert_match version.to_s, shell_output("#{bin}/foreman version")
  end
end
